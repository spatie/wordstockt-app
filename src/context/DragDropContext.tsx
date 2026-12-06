/**
 * DragDropContext - Modern drag and drop using react-native-reanimated + Gesture API
 *
 * ARCHITECTURE:
 * - Uses Gesture.Pan() from react-native-gesture-handler v2+
 * - Uses react-native-reanimated for UI thread animations
 * - Gesture callbacks run on UI thread via worklets
 * - Only calls JS thread via scheduleOnRN when needed (state updates)
 *
 * DRAG FLOW:
 * 1. User touches a draggable item
 * 2. Gesture.Pan().onStart() - identify item via hit testing, show floating tile
 * 3. Gesture.Pan().onUpdate() - update position on UI thread (instant, no bridge)
 * 4. Gesture.Pan().onEnd() - determine drop target, animate to destination
 * 5. Animation completes - update game state
 */
import React, {
  createContext,
  useContext,
  useState,
  useCallback,
  useRef,
  useMemo,
  useEffect,
  useLayoutEffect,
} from 'react';
import {
  View,
  StyleSheet,
  Platform,
  LayoutChangeEvent,
  Text,
  ScrollView,
  Pressable,
} from 'react-native';
import Clipboard from '@react-native-clipboard/clipboard';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  useDerivedValue,
  useAnimatedReaction,
  withTiming,
  withSpring,
  Easing,
  SharedValue,
  interpolateColor,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { TILE_SIZE, SLOT_COUNT, SPRING_CONFIG_FAST } from '../config/constants';
import { Tile } from '../components/game/Tile';
import { create } from 'zustand';
import { useGameStore, useIsSwapMode } from '../stores/gameStore';
import {
  getBoardCellCenter,
  getRackSlotCenter,
  getBoardCellFromPosition,
  getRackSlotFromPosition,
  BoardLayout,
  RackLayout,
} from '../utils/dragMath';
import type { Tile as TileType, PendingTile } from '../types';

// ============================================================================
// Types
// ============================================================================

type DragSource =
  { type: 'rack'; rackIndex: number } | { type: 'board'; x: number; y: number };

type DropTarget =
  | { type: 'board'; x: number; y: number }
  | { type: 'rack'; slotIndex: number }
  | null;

type DragStatus = 'idle' | 'dragging' | 'settling';

interface DraggableItem {
  id: string;
  hitArea: { x: number; y: number; width: number; height: number };
  tile: TileType | PendingTile;
  source: DragSource;
  onDragEnd?: (target: DropTarget, wasDragged: boolean) => boolean;
}

interface RackDropInfo {
  rackIndex: number;
  dropX: number;
}

interface RecallingTile {
  tile: TileType;
  startX: number;
  startY: number;
  endX: number;
  endY: number;
  startScale: number; // Scale at board size (cellSize / TILE_SIZE)
  endScale: number;
}

// ============================================================================
// Context Interface
// ============================================================================

interface DragDropContextType {
  // State
  isDragging: boolean;
  isSettling: boolean;
  dragSource: DragSource | null;
  dragTile: TileType | null;
  settlingTarget: DropTarget;
  recallingRackIndices: number[];
  recallingRackIndicesShared: SharedValue<number[]>;
  recallingBoardPositions: { x: number; y: number }[];
  recallingBoardPositionsShared: SharedValue<{ x: number; y: number }[]>;
  boardLayout: BoardLayout | null;

  // Rack drop tracking (for spring animation)
  getLastRackDrop: () => RackDropInfo | null;
  clearLastRackDrop: () => void;

  // Layout setters
  setBoardLayout: (layout: BoardLayout) => void;
  setRackLayout: (layout: RackLayout) => void;

  // Tile data sync (for external components to update shared values)
  // hiddenRackIndices: tiles placed on the board. They stay available for
  // drawing the floating tile but can't be picked up from their empty slot.
  updateRackTiles: (
    tiles: (TileType | null)[],
    hiddenRackIndices?: ReadonlySet<number>
  ) => void;

  // Draggable registration (for hit testing)
  registerDraggable: (
    id: string,
    hitArea: { x: number; y: number; width: number; height: number },
    tile: TileType | PendingTile,
    source: DragSource,
    onDragEnd?: (target: DropTarget, wasDragged: boolean) => boolean
  ) => void;
  unregisterDraggable: (id: string) => void;

  // Web-only: direct drag control (pointer events)
  startDragFromRack: (
    tile: TileType,
    rackIndex: number,
    x: number,
    y: number
  ) => void;
  startDragFromBoard: (
    tile: PendingTile,
    boardX: number,
    boardY: number,
    x: number,
    y: number
  ) => void;
  updateDrag: (x: number, y: number) => void;
  endDrag: (onComplete?: (target: DropTarget) => void) => DropTarget;

  // Recall animation
  startRecallAnimation: (
    tiles: (TileType & {
      x: number;
      y: number;
      rackIndex: number;
      visualSlot: number;
    })[],
    onStart: () => void,
    onComplete: () => void
  ) => void;

  // Utility
  getBoardCell: (x: number, y: number) => { x: number; y: number } | null;

  // Shared values for immediate UI updates (worklet access)
  draggingRackIndexShared: SharedValue<number>;
  draggingBoardPositionShared: SharedValue<{ x: number; y: number } | null>;
  settlingTargetShared: SharedValue<{ x: number; y: number } | null>;

  // Rack permutation (UI-thread source of truth during gameplay)
  rackPermutationShared: SharedValue<number[]>;
  insertRackTileWorklet: (
    sourceActualIndex: number,
    targetVisualSlot: number
  ) => void;
  shuffleRackWorklet: () => void;
  // JS-callable function to update permutation (for shuffle with filledIndices)
  setRackPermutation: (permutation: number[]) => void;
}

// ============================================================================
// Debug Logging (set to true to diagnose coordinate issues)
// ============================================================================

const DEBUG_DRAG = false;
const SHOW_DEBUG_OVERLAY = false; // Set to true to show on-screen debug info

interface DebugInfo {
  timestamp: string;
  dropPosition: { x: number; y: number } | null;
  boardLayout: BoardLayout | null;
  containerOffset: { x: number; y: number } | null;
  cellResult: { x: number; y: number } | null;
  rackLayout: RackLayout | null;
  sharedValues: {
    boardLeft: number;
    boardTop: number;
    cellSize: number;
  } | null;
  placementResult?: 'pending' | 'success' | 'failed';
  failReason?: string;
}

function debugLog(...args: unknown[]) {
  'worklet';
  if (DEBUG_DRAG) {
    console.log('[DragDrop]', ...args);
  }
}

// ============================================================================
// Constants
// ============================================================================

const DRAG_ACTIVATION_DISTANCE = 0;
const SETTLE_DURATION = 180;
const SETTLE_EASING = Easing.out(Easing.quad);
// Picking up a tile: it grows a little and glides its center under the finger
const LIFT_SCALE = 1.1;
const LIFT_SPRING = { damping: 18, stiffness: 320 };
const LIFT_DURATION = 120;
// Keep the board target visible above the finger on small Android screens.
const BOARD_DRAG_LIFT = Platform.OS === 'android' ? 42 : 0;
const RECALL_DURATION = 500;
// No cooldown - allows immediate consecutive drags
const DRAG_COOLDOWN_MS = 0;
// Android needs larger touch tolerance due to measureInWindow() variance
const TOUCH_TOLERANCE_PX = Platform.OS === 'android' ? 10 : 2;

// ============================================================================
// Position System (SIMPLIFIED)
// ============================================================================
//
// ALL positions are stored as the CENTER of where the visual tile should appear.
// The animated style converts center → top-left for the transform.
//
// This makes calculations intuitive:
// - Drag position = touch point (center of tile follows finger)
// - Board drop = cell center
// - Rack slot = slot center
//
// The TILE_SIZE container holds a tile that scales. After scaling, the visual
// tile is smaller but still centered in the container. React Native scales
// from the center, so the visual center stays at the same point.

// ============================================================================
// Floating Tile Components (Reanimated)
// ============================================================================

// Per-rack-slot floating tile - no sync needed, each knows its content!
// Visibility is controlled by worklet checking if this rackIndex is being dragged.
interface RackFloatingTileProps {
  tile: TileType | null;
  rackIndex: number;
  positionX: SharedValue<number>;
  positionY: SharedValue<number>;
  grabOffsetX: SharedValue<number>;
  grabOffsetY: SharedValue<number>;
  scale: SharedValue<number>;
  liftProgress: SharedValue<number>;
  draggingRackIndex: SharedValue<number>;
}

function RackFloatingTile({
  tile,
  rackIndex,
  positionX,
  positionY,
  grabOffsetX,
  grabOffsetY,
  scale,
  liftProgress,
  draggingRackIndex,
}: RackFloatingTileProps) {
  // Track whether this tile is currently being dragged (via React state for re-render)
  const [isDraggingThis, setIsDraggingThis] = useState(false);

  // Keep a ref with the last valid tile (so we can show it even after prop becomes null)
  // Initialize with current tile to handle immediate drag after mount
  const lastValidTileRef = useRef<TileType | null>(tile);
  useEffect(() => {
    if (tile) {
      lastValidTileRef.current = tile;
    }
  }, [tile]);

  // Derive visibility based on whether this rackIndex is being dragged
  const isVisible = useDerivedValue(() => {
    'worklet';
    return draggingRackIndex.value === rackIndex ? 1 : 0;
  }, [rackIndex]);

  // Track drag state changes - when dragging starts/ends, update React state
  useAnimatedReaction(
    () => draggingRackIndex.value === rackIndex,
    (isThisDragging, wasThisDragging) => {
      if (isThisDragging && !wasThisDragging) {
        scheduleOnRN(setIsDraggingThis, true);
      } else if (!isThisDragging && wasThisDragging) {
        scheduleOnRN(setIsDraggingThis, false);
      }
    },
    [rackIndex]
  );

  // During drag, use the last valid tile (from ref) to prevent disappearing
  // After drag ends, use the current tile prop
  const displayTile = isDraggingThis ? lastValidTileRef.current : tile;

  // Use CSS scale for smooth animation without React state delay
  const animatedStyle = useAnimatedStyle(() => {
    'worklet';
    return {
      transform: [
        { translateX: positionX.value + grabOffsetX.value - TILE_SIZE / 2 },
        { translateY: positionY.value + grabOffsetY.value - TILE_SIZE / 2 },
        { scale: scale.value },
      ],
      opacity: isVisible.value,
    };
  });

  return (
    <Animated.View
      style={[styles.floatingTile, animatedStyle]}
      pointerEvents="none"
    >
      {displayTile && (
        <Tile
          letter={displayTile.letter}
          points={displayTile.points}
          isBlank={displayTile.isBlank}
          liftProgress={liftProgress}
        />
      )}
    </Animated.View>
  );
}

// Board floating tile - for dragging pending tiles from board
// Uses shared values for immediate rendering without waiting for JS bridge
interface BoardFloatingTileProps {
  tile: TileType | null;
  positionX: SharedValue<number>;
  positionY: SharedValue<number>;
  grabOffsetX: SharedValue<number>;
  grabOffsetY: SharedValue<number>;
  scale: SharedValue<number>;
  liftProgress: SharedValue<number>;
  opacity: SharedValue<number>;
  shouldShow: boolean;
  draggingBoardPosition: SharedValue<{ x: number; y: number } | null>;
  pendingBoardPosition: { x: number; y: number } | null;
  boardTilesShared: SharedValue<
    Record<string, [string, number, boolean, number]>
  >;
}

function BoardFloatingTile({
  tile,
  positionX,
  positionY,
  grabOffsetX,
  grabOffsetY,
  scale,
  liftProgress,
  opacity,
  shouldShow,
  draggingBoardPosition,
  pendingBoardPosition,
  boardTilesShared,
}: BoardFloatingTileProps) {
  // Track tile data from shared values for immediate rendering (no JS bridge delay)
  const [immediateTile, setImmediateTile] = useState<{
    letter: string;
    points: number;
    isBlank: boolean;
  } | null>(null);

  // React to dragging position changes - look up tile data from boardTilesShared
  // This fires on UI thread immediately when draggingBoardPosition changes
  useAnimatedReaction(
    () => draggingBoardPosition.value,
    (pos, prevPos) => {
      if (pos && (!prevPos || pos.x !== prevPos.x || pos.y !== prevPos.y)) {
        // Look up tile data from shared board tiles
        const key = `${pos.x},${pos.y}`;
        const tileData = boardTilesShared.value[key];
        if (tileData) {
          // Set opacity to 1 here on UI thread - fires in same frame as drag start
          opacity.value = 1;
          scheduleOnRN(setImmediateTile, {
            letter: tileData[0],
            points: tileData[1],
            isBlank: tileData[2],
          });
        }
      } else if (!pos && prevPos) {
        // Clear when dragging ends
        scheduleOnRN(setImmediateTile, null);
      }
    },
    []
  );

  // When tile is ready and shouldShow is true, ensure visibility is set
  // (This is a fallback - worklet should have already set these)
  useLayoutEffect(() => {
    if (shouldShow && tile && pendingBoardPosition) {
      opacity.value = 1;
      draggingBoardPosition.value = pendingBoardPosition;
    }
  }, [shouldShow, tile, pendingBoardPosition, opacity, draggingBoardPosition]);

  // Use CSS scale for smooth animation without React state delay
  const animatedStyle = useAnimatedStyle(() => {
    'worklet';
    return {
      transform: [
        { translateX: positionX.value + grabOffsetX.value - TILE_SIZE / 2 },
        { translateY: positionY.value + grabOffsetY.value - TILE_SIZE / 2 },
        { scale: scale.value },
      ],
      opacity: opacity.value,
    };
  });

  // Use immediate tile data from shared values, fall back to React state
  const displayTile = immediateTile || tile;

  return (
    <Animated.View
      style={[styles.floatingTile, animatedStyle]}
      pointerEvents="none"
    >
      {displayTile && (
        <Tile
          letter={displayTile.letter}
          points={displayTile.points}
          isBlank={displayTile.isBlank}
          liftProgress={liftProgress}
        />
      )}
    </Animated.View>
  );
}

// ============================================================================
// Recalling Tiles Component (Reanimated)
// ============================================================================

interface RecallingTilesProps {
  tiles: RecallingTile[];
  progress: SharedValue<number>;
}

function RecallingTiles({ tiles, progress }: RecallingTilesProps) {
  return (
    <>
      {tiles.map((rt, index) => (
        <RecallingTileItem key={index} tile={rt} progress={progress} />
      ))}
    </>
  );
}

// Color constants for recall animation
const PENDING_TILE_BG = '#FFFFF0'; // Bright ivory (pending tiles on board)
const RACK_TILE_BG = '#E8E4DC'; // Classic beige (rack tiles)
const PENDING_BORDER_LIGHT = '#FFFFF8';
const PENDING_BORDER_DARK = '#E0E0D0';
const RACK_BORDER_LIGHT = '#F5F3EF';
const RACK_BORDER_DARK = '#B8B4AA';

// Lightweight tile for recall animation - avoids full Tile component overhead
const RecallingTileItem = React.memo(function RecallingTileItem({
  tile,
  progress,
}: {
  tile: RecallingTile;
  progress: SharedValue<number>;
}) {
  // Animated position, scale, and fade-in
  const animatedContainerStyle = useAnimatedStyle(() => {
    'worklet';
    const p = progress.value;
    const centerX = tile.startX + (tile.endX - tile.startX) * p;
    const centerY = tile.startY + (tile.endY - tile.startY) * p;
    // Animate scale from board size to rack size
    const currentScale =
      tile.startScale + (tile.endScale - tile.startScale) * p;
    return {
      transform: [
        { translateX: centerX - TILE_SIZE / 2 },
        { translateY: centerY - TILE_SIZE / 2 },
        { scale: currentScale },
      ],
      // Only visible once animation has started
      opacity: p > 0 ? 1 : 0,
    };
  });

  // Animated colors - transition from pending (board) to rack colors
  const animatedTileStyle = useAnimatedStyle(() => {
    'worklet';
    const p = progress.value;
    return {
      backgroundColor: interpolateColor(
        p,
        [0, 1],
        [PENDING_TILE_BG, RACK_TILE_BG]
      ),
      borderTopColor: interpolateColor(
        p,
        [0, 1],
        [PENDING_BORDER_LIGHT, RACK_BORDER_LIGHT]
      ),
      borderLeftColor: interpolateColor(
        p,
        [0, 1],
        [PENDING_BORDER_LIGHT, RACK_BORDER_LIGHT]
      ),
      borderBottomColor: interpolateColor(
        p,
        [0, 1],
        [PENDING_BORDER_DARK, RACK_BORDER_DARK]
      ),
      borderRightColor: interpolateColor(
        p,
        [0, 1],
        [PENDING_BORDER_DARK, RACK_BORDER_DARK]
      ),
    };
  });

  // Simple tile rendering without full Tile component hooks
  const displayLetter = tile.tile.letter === '*' ? '' : tile.tile.letter;
  const points = tile.tile.points;

  return (
    <Animated.View
      style={[styles.floatingTile, animatedContainerStyle]}
      pointerEvents="none"
    >
      <Animated.View style={[styles.simpleTile, animatedTileStyle]}>
        <Text style={styles.simpleTileLetter}>{displayLetter}</Text>
        <Text style={styles.simpleTilePoints}>{points}</Text>
      </Animated.View>
    </Animated.View>
  );
});

// ============================================================================
// Context
// ============================================================================

const DragDropContext = createContext<DragDropContextType | null>(null);

// ----------------------------------------------------------------------------
// Board cell access
// ----------------------------------------------------------------------------
// The board has 225 cells. If each one read the full context, every change in
// drag state (dragging, settling, idle) would re-render all of them, which
// blocked the JS thread for ~300ms per drop. Cells instead get a context that
// never changes and subscribe to a small store for just their own drag state.

interface BoardDragState {
  dragStatus: DragStatus;
  dragSource: DragSource | null;
  settlingTarget: DropTarget;
  recallingBoardPositions: { x: number; y: number }[];
  boardLayout: BoardLayout | null;
}

const useBoardDragStore = create<BoardDragState>()(() => ({
  dragStatus: 'idle',
  dragSource: null,
  settlingTarget: null,
  recallingBoardPositions: [],
  boardLayout: null,
}));

interface BoardCellDragApi {
  startDragFromBoard: DragDropContextType['startDragFromBoard'];
  updateDrag: DragDropContextType['updateDrag'];
  endDrag: DragDropContextType['endDrag'];
  registerDraggable: DragDropContextType['registerDraggable'];
  unregisterDraggable: DragDropContextType['unregisterDraggable'];
  recallingBoardPositionsShared: DragDropContextType['recallingBoardPositionsShared'];
  draggingBoardPositionShared: DragDropContextType['draggingBoardPositionShared'];
  settlingTargetShared: DragDropContextType['settlingTargetShared'];
}

const BoardCellDragContext = createContext<BoardCellDragApi | null>(null);

export function DragDropProvider({ children }: { children: React.ReactNode }) {
  // -------------------------------------------------------------------------
  // React State (for re-renders)
  // -------------------------------------------------------------------------
  const [dragStatus, setDragStatus] = useState<DragStatus>('idle');
  const [dragTile, setDragTile] = useState<TileType | null>(null);
  const [dragSource, setDragSource] = useState<DragSource | null>(null);
  const [settlingTarget, setSettlingTarget] = useState<DropTarget>(null);
  const [recallingTiles, setRecallingTiles] = useState<RecallingTile[]>([]);
  const [recallingRackIndices, setRecallingRackIndices] = useState<number[]>(
    []
  );
  const [recallingBoardPositions, setRecallingBoardPositions] = useState<
    { x: number; y: number }[]
  >([]);
  const [boardLayout, setBoardLayoutState] = useState<BoardLayout | null>(null);

  // Track rack tiles for per-tile floating tiles (no sync issues!)
  const [rackTiles, setRackTiles] = useState<(TileType | null)[]>(
    new Array(7).fill(null)
  );

  // Track board floating tile separately (for pending tiles dragged from board)
  const [boardFloatingTile, setBoardFloatingTile] = useState<TileType | null>(
    null
  );

  // Debug overlay state
  const [debugInfo, setDebugInfo] = useState<DebugInfo[]>([]);
  const [boardFloatingShouldShow, setBoardFloatingShouldShow] = useState(false);
  const [pendingBoardPosition, setPendingBoardPosition] = useState<{
    x: number;
    y: number;
  } | null>(null);
  const boardFloatingOpacity = useSharedValue(0);

  // -------------------------------------------------------------------------
  // Shared Values (UI thread, no bridge)
  // -------------------------------------------------------------------------
  const positionX = useSharedValue(0);
  const positionY = useSharedValue(0);
  const scale = useSharedValue(1);
  // Offset from the finger to the tile center at pickup, animated to zero so
  // the tile doesn't jump under the finger on the first move
  const grabOffsetX = useSharedValue(0);
  const grabOffsetY = useSharedValue(0);
  // 0 = rack tile look, 1 = pending board tile look (see Tile liftProgress)
  const liftProgress = useSharedValue(0);
  const recallProgress = useSharedValue(0);
  const isDraggingShared = useSharedValue(false); // For worklet access
  const isSwapModeShared = useSharedValue(false); // For worklet access
  const dragSessionIdShared = useSharedValue(0); // Tracks drag session to prevent stale settle callbacks

  // Shared values for drag state (to avoid JS thread during active drag)
  const dragTileShared = useSharedValue<[string, number, boolean] | null>(null); // [letter, points, isBlank]
  const dragSourceShared = useSharedValue<{
    type: 'rack' | 'board';
    rackIndex?: number;
    x?: number;
    y?: number;
  } | null>(null);
  const lastDragEndTimeShared = useSharedValue(0);

  // Shared values for immediate tile hiding (prevents visual glitch)
  const draggingRackIndexShared = useSharedValue(-1); // -1 means no rack tile is dragging
  const draggingBoardPositionShared = useSharedValue<{
    x: number;
    y: number;
  } | null>(null);
  // Board position being settled to - hides target cell until floating tile settles
  const settlingTargetShared = useSharedValue<{
    x: number;
    y: number;
  } | null>(null);
  // Rack indices being recalled - updates immediately on UI thread (no React state delay)
  const recallingRackIndicesShared = useSharedValue<number[]>([]);
  // Board positions being recalled - updates immediately on UI thread (no React state delay)
  const recallingBoardPositionsShared = useSharedValue<
    { x: number; y: number }[]
  >([]);

  // Flag to indicate animation was started in worklet (skip JS-side animation)
  const animationStartedInWorklet = useSharedValue(false);

  // Shrink a floating tile back to rack size and look while it returns, so
  // the rack tile takes over without a jump
  const animateToRackLook = useCallback(() => {
    const rack = rackLayoutRef.current;
    scale.value = withTiming(
      (rack ? Math.min(rack.width, rack.height) : TILE_SIZE) / TILE_SIZE,
      {
        duration: SETTLE_DURATION,
        easing: SETTLE_EASING,
      }
    );
    liftProgress.value = withTiming(0, {
      duration: SETTLE_DURATION,
      easing: SETTLE_EASING,
    });
  }, [scale, liftProgress]);

  // Shared values for rack layout (accessed in worklet for gesture decisions)
  const rackTopShared = useSharedValue(0);
  const rackBottomShared = useSharedValue(0);
  const rackLeftShared = useSharedValue(0);
  const rackWidthShared = useSharedValue(0);

  // Shared values for board layout (accessed in worklet for hit testing)
  const boardLeftShared = useSharedValue(0);
  const boardTopShared = useSharedValue(0);
  const boardCellSizeShared = useSharedValue(0);
  const boardSizeShared = useSharedValue(15); // 15x15 board

  // Shared values for rack permutation (accessed in worklet for hit testing)
  const rackPermutationShared = useSharedValue([0, 1, 2, 3, 4, 5, 6]);

  // Shared values for storing tile data (accessed in worklet for drag operations)
  // Format: [letter, points, isBlank] for each rack index
  const rackTilesShared = useSharedValue<([string, number, boolean] | null)[]>(
    new Array(7).fill(null)
  );

  // Shared values for board tiles (pending tiles only)
  // Format: Map-like structure using string keys "x,y" -> [letter, points, isBlank, rackIndex]
  const boardTilesShared = useSharedValue<
    Record<string, [string, number, boolean, number]>
  >({});

  // Sync swap mode state to shared value for worklet access
  const isSwapMode = useIsSwapMode();
  useEffect(() => {
    isSwapModeShared.value = isSwapMode;
  }, [isSwapMode, isSwapModeShared]);

  // Reset React state when game changes
  const currentGameUlid = useGameStore((state) => state.currentGameUlid);
  const prevGameUlidRef = useRef<string | null>(null);
  useEffect(() => {
    if (
      prevGameUlidRef.current !== null &&
      prevGameUlidRef.current !== currentGameUlid
    ) {
      // Game changed - reset React state
      setDragStatus('idle');
      setDragTile(null);
      setDragSource(null);
      setSettlingTarget(null);
      setRecallingTiles([]);
      setRecallingRackIndices([]);
      setRecallingBoardPositions([]);
      setBoardFloatingTile(null);
      setBoardFloatingShouldShow(false);
      setPendingBoardPosition(null);
      boardFloatingOpacity.value = 0;
      scale.value = 1;
      recallProgress.value = 0;
      recallingBoardPositionsShared.value = [];
    }
    prevGameUlidRef.current = currentGameUlid;
  }, [
    currentGameUlid,
    boardFloatingOpacity,
    scale,
    recallProgress,
    recallingBoardPositionsShared,
  ]);

  // Sync game state to shared values for worklet access
  // Re-runs when currentGameUlid changes (including after Zustand hydration)
  useEffect(() => {
    if (!currentGameUlid) return;

    const state = useGameStore.getState();
    const gameState = state.gameStates[currentGameUlid];
    if (!gameState) return;

    // Update rack permutation
    rackPermutationShared.value = gameState.rackPermutation || [
      0, 1, 2, 3, 4, 5, 6,
    ];

    // Update board tiles (pending tiles only)
    const newBoardTiles: Record<string, [string, number, boolean, number]> = {};
    gameState.pendingTiles.forEach((tile) => {
      const key = `${tile.x},${tile.y}`;
      newBoardTiles[key] = [
        tile.letter,
        tile.points,
        tile.isBlank,
        tile.rackIndex,
      ];
    });
    boardTilesShared.value = newBoardTiles;
  }, [currentGameUlid, rackPermutationShared, boardTilesShared]);

  // Subscribe to game store changes to keep shared values in sync
  useEffect(() => {
    // Initialize with current game to avoid false "game change" detection on first callback
    let lastGameUlid: string | null = useGameStore.getState().currentGameUlid;

    const unsubscribe = useGameStore.subscribe((state, prevState) => {
      const currentGameUlid = state.currentGameUlid;
      if (!currentGameUlid) return;

      const gameState = state.gameStates[currentGameUlid];
      if (!gameState) return;

      // Detect actual game switch (switching between two different games, not initial load)
      const isGameSwitch =
        lastGameUlid !== null && currentGameUlid !== lastGameUlid;

      // Always track the current game
      if (currentGameUlid !== lastGameUlid) {
        lastGameUlid = currentGameUlid;
      }

      // Only reset drag state when actually switching between games
      if (isGameSwitch) {
        // Reset drag state on game switch
        isDraggingShared.value = false;
        draggingRackIndexShared.value = -1;
        draggingBoardPositionShared.value = null;
        dragTileShared.value = null;
        dragSourceShared.value = null;

        // Clear draggables map - new game will re-register its tiles
        draggablesRef.current.clear();

        // Reset refs
        isDraggingRef.current = false;
        activeDragRef.current = null;
        currentPositionRef.current = { x: 0, y: 0 };
      }

      const prevGameState = prevState.gameStates[currentGameUlid];

      // Update if game switched OR pending tiles changed OR rack permutation changed
      if (
        isGameSwitch ||
        gameState.pendingTiles !== prevGameState?.pendingTiles ||
        gameState.rackPermutation !== prevGameState?.rackPermutation
      ) {
        // Update rack permutation
        rackPermutationShared.value = gameState.rackPermutation || [
          0, 1, 2, 3, 4, 5, 6,
        ];

        // Update board tiles (pending tiles only)
        const newBoardTiles: Record<string, [string, number, boolean, number]> =
          {};
        gameState.pendingTiles.forEach((tile) => {
          const key = `${tile.x},${tile.y}`;
          newBoardTiles[key] = [
            tile.letter,
            tile.points,
            tile.isBlank,
            tile.rackIndex,
          ];
        });
        boardTilesShared.value = newBoardTiles;
      }
    });

    return unsubscribe;
  }, [
    rackPermutationShared,
    boardTilesShared,
    isDraggingShared,
    draggingRackIndexShared,
    draggingBoardPositionShared,
    dragTileShared,
    dragSourceShared,
  ]);

  // -------------------------------------------------------------------------
  // Refs (synchronous access, no re-renders)
  // -------------------------------------------------------------------------
  const draggablesRef = useRef<Map<string, DraggableItem>>(new Map());
  const boardLayoutRef = useRef<BoardLayout | null>(null);
  const rackLayoutRef = useRef<RackLayout | null>(null);
  const lastRackDropRef = useRef<RackDropInfo | null>(null);
  const lastDragEndTimeRef = useRef(0);
  const activeDragRef = useRef<{
    id: string;
    tile: TileType | PendingTile;
    source: DragSource;
    onDragEnd?: (target: DropTarget, wasDragged: boolean) => boolean;
  } | null>(null);
  const isDraggingRef = useRef(false);
  const currentPositionRef = useRef({ x: 0, y: 0 });

  // Container offset from screen (to convert absolute coordinates to container-relative)
  const containerRef = useRef<React.ComponentRef<typeof View>>(null);
  const containerOffsetRef = useRef({ x: 0, y: 0 });
  // The same offset for the UI thread (drop animations run as worklets)
  const containerOffsetX = useSharedValue(0);
  const containerOffsetY = useSharedValue(0);

  // Handler refs for worklet callbacks (needed because scheduleOnRN requires stable refs)
  const handleGestureStartRef = useRef<(x: number, y: number) => void>(
    () => {}
  );
  const handleGestureEndRef = useRef<() => void>(() => {});
  const updatePositionRefFn = useRef<(x: number, y: number) => void>(() => {});

  // Refs for animation completion callbacks (prevents GC on real devices)
  const pendingSettleRef = useRef<{
    target: DropTarget;
    source: DragSource;
    tile: TileType | PendingTile;
    onComplete?: (target: DropTarget) => void;
    dragCallback?: (target: DropTarget, wasDragged: boolean) => boolean;
    placementSuccess?: boolean; // Set by deferred placement callback
    sessionId: number; // Session ID to detect stale callbacks
  } | null>(null);
  const settleAnimationCompleteRef = useRef(false);
  const pendingRecallCompleteRef = useRef<(() => void) | null>(null);

  // Track fire-and-forget timers so they can be cancelled on unmount.
  // Prevents callbacks from writing to shared values/state after unmount.
  const pendingTimersRef = useRef<Set<ReturnType<typeof setTimeout>>>(
    new Set()
  );
  // Schedules a timeout, tracks its id, and auto-removes the id when it fires.
  // Behavior-preserving: same delay/callback, only adds cancellability.
  const trackTimer = useCallback((callback: () => void, delay: number) => {
    const id = setTimeout(() => {
      pendingTimersRef.current.delete(id);
      callback();
    }, delay);
    pendingTimersRef.current.add(id);
    return id;
  }, []);

  // Clear any outstanding tracked timers on unmount.
  useEffect(() => {
    const timers = pendingTimersRef.current;
    return () => {
      timers.forEach((id) => clearTimeout(id));
      timers.clear();
    };
  }, []);

  // -------------------------------------------------------------------------
  // Derived State
  // -------------------------------------------------------------------------
  const isDragging = dragStatus === 'dragging';
  const isSettling = dragStatus === 'settling';

  useLayoutEffect(() => {
    useBoardDragStore.setState({
      dragStatus,
      dragSource,
      settlingTarget,
      recallingBoardPositions,
    });
  }, [dragStatus, dragSource, settlingTarget, recallingBoardPositions]);

  // Reset store drag state when drag completes
  useEffect(() => {
    if (dragStatus === 'idle') {
      useGameStore.getState().setRackDragging(false);
    }
  }, [dragStatus]);

  // -------------------------------------------------------------------------
  // Registration Functions
  // -------------------------------------------------------------------------
  const registerDraggable = useCallback(
    (
      id: string,
      hitArea: { x: number; y: number; width: number; height: number },
      tile: TileType | PendingTile,
      source: DragSource,
      onDragEnd?: (target: DropTarget, wasDragged: boolean) => boolean
    ) => {
      draggablesRef.current.set(id, { id, hitArea, tile, source, onDragEnd });
    },
    []
  );

  const unregisterDraggable = useCallback((id: string) => {
    draggablesRef.current.delete(id);
  }, []);

  // -------------------------------------------------------------------------
  // Layout Functions
  // -------------------------------------------------------------------------
  const setBoardLayout = useCallback(
    (layout: BoardLayout) => {
      const previous = boardLayoutRef.current;
      if (
        previous &&
        previous.x === layout.x &&
        previous.y === layout.y &&
        previous.width === layout.width &&
        previous.height === layout.height &&
        previous.cellSize === layout.cellSize
      ) {
        return;
      }

      boardLayoutRef.current = layout;
      // Board cells subscribe to the layout; only notify them when it moved
      const current = useBoardDragStore.getState().boardLayout;
      if (
        !current ||
        current.x !== layout.x ||
        current.y !== layout.y ||
        current.width !== layout.width ||
        current.cellSize !== layout.cellSize
      ) {
        useBoardDragStore.setState({ boardLayout: layout });
      }
      // Sync to shared values for worklet access (hit testing)
      boardLeftShared.value = layout.x;
      boardTopShared.value = layout.y;
      boardCellSizeShared.value = layout.cellSize;
      // BoardCell needs a React update to register pending tiles after measurement.
      setBoardLayoutState(layout);
    },
    [boardLeftShared, boardTopShared, boardCellSizeShared]
  );

  const setRackLayout = useCallback(
    (layout: RackLayout) => {
      rackLayoutRef.current = layout;
      // Sync to shared values for worklet access (gesture decisions)
      rackTopShared.value = layout.y;
      rackBottomShared.value = layout.y + layout.height;
      rackLeftShared.value = layout.x;
      rackWidthShared.value = layout.width;
    },
    [rackTopShared, rackBottomShared, rackLeftShared, rackWidthShared]
  );

  const getBoardCell = useCallback((x: number, y: number) => {
    if (!boardLayoutRef.current) return null;
    return getBoardCellFromPosition(x, y, boardLayoutRef.current);
  }, []);

  // -------------------------------------------------------------------------
  // Rack Drop Tracking
  // -------------------------------------------------------------------------
  const getLastRackDrop = useCallback(() => lastRackDropRef.current, []);
  const clearLastRackDrop = useCallback(() => {
    lastRackDropRef.current = null;
  }, []);

  // Update rack tiles in shared values AND React state (called by external components)
  const updateRackTiles = useCallback(
    (tiles: (TileType | null)[], hiddenRackIndices?: ReadonlySet<number>) => {
      // Update shared values for worklet hit testing
      const newRackTilesShared = new Array(7).fill(null) as (
        [string, number, boolean] | null
      )[];
      tiles.forEach((tile, index) => {
        if (tile && !hiddenRackIndices?.has(index)) {
          newRackTilesShared[index] = [tile.letter, tile.points, tile.isBlank];
        }
      });
      rackTilesShared.value = newRackTilesShared;

      // Update React state for per-tile floating tiles (no sync needed!)
      // Clone the array to ensure React sees a new reference and re-renders
      setRackTiles([...tiles]);
    },
    [rackTilesShared]
  );

  // Measure container offset from screen (for converting absolute coordinates)
  const measureContainerOffset = useCallback(() => {
    containerRef.current?.measureInWindow((x, y) => {
      containerOffsetRef.current = { x, y };
      // Keep the worklet copy in step with every measurement, otherwise drop
      // animations aim at a stale position and the tile jumps when it lands
      containerOffsetX.value = x;
      containerOffsetY.value = y;
    });
  }, [containerOffsetX, containerOffsetY]);

  const handleContainerLayout = useCallback(
    (_event: LayoutChangeEvent) => {
      // Measure after a short delay to ensure layout is complete
      trackTimer(measureContainerOffset, 50);
    },
    [measureContainerOffset, trackTimer]
  );

  // -------------------------------------------------------------------------
  // Hit Testing (Worklet Versions for UI Thread)
  // -------------------------------------------------------------------------

  // Worklet version of rack hit testing - runs on UI thread for instant response
  const findRackTileAtPositionWorklet = useCallback(
    (x: number, y: number) => {
      'worklet';
      // Check if within rack bounds (with touch tolerance)
      if (
        y < rackTopShared.value - TOUCH_TOLERANCE_PX ||
        y > rackBottomShared.value + TOUCH_TOLERANCE_PX ||
        x < rackLeftShared.value - TOUCH_TOLERANCE_PX ||
        x > rackLeftShared.value + rackWidthShared.value + TOUCH_TOLERANCE_PX
      ) {
        return null;
      }

      // Calculate visual slot from position
      const rackHeight = rackBottomShared.value - rackTopShared.value;
      const tileSize = Math.min(rackWidthShared.value, rackHeight);
      const slotWidth = (rackWidthShared.value - tileSize) / (SLOT_COUNT - 1);
      const relativeX = x - rackLeftShared.value;
      const visualSlot = Math.floor(relativeX / slotWidth);

      // Check if within tile (with touch tolerance for gaps)
      const posInSlot = relativeX - visualSlot * slotWidth;
      if (
        posInSlot > tileSize + TOUCH_TOLERANCE_PX ||
        visualSlot < 0 ||
        visualSlot >= SLOT_COUNT
      ) {
        // If we're close to a slot boundary, try the adjacent slot
        if (
          visualSlot >= 0 &&
          visualSlot < SLOT_COUNT - 1 &&
          posInSlot > tileSize - TOUCH_TOLERANCE_PX &&
          posInSlot <= slotWidth + TOUCH_TOLERANCE_PX
        ) {
          // Touch is in the gap, try next slot
          const nextSlot = visualSlot + 1;
          if (nextSlot < SLOT_COUNT) {
            const nextActualRackIndex = rackPermutationShared.value[nextSlot];
            if (nextActualRackIndex !== undefined) {
              const nextTileData = rackTilesShared.value[nextActualRackIndex];
              if (nextTileData) {
                const [letter, points, isBlank] = nextTileData;
                return {
                  type: 'rack' as const,
                  rackIndex: nextActualRackIndex,
                  visualSlot: nextSlot,
                  tile: { letter, points, isBlank },
                  hitArea: {
                    x: rackLeftShared.value + nextSlot * slotWidth,
                    y: rackTopShared.value,
                    width: tileSize,
                    height: tileSize,
                  },
                };
              }
            }
          }
        }
        return null;
      }

      // Get actual rack index from permutation
      const permutation = rackPermutationShared.value;
      const actualRackIndex = permutation[visualSlot];
      if (actualRackIndex === undefined) {
        return null;
      }

      // Get tile data from shared values
      const tileData = rackTilesShared.value[actualRackIndex];
      if (!tileData) {
        return null;
      }

      const [letter, points, isBlank] = tileData;

      return {
        type: 'rack' as const,
        rackIndex: actualRackIndex,
        visualSlot,
        tile: { letter, points, isBlank },
        hitArea: {
          x: rackLeftShared.value + visualSlot * slotWidth,
          y: rackTopShared.value,
          width: tileSize,
          height: tileSize,
        },
      };
    },
    [
      rackTopShared,
      rackBottomShared,
      rackLeftShared,
      rackWidthShared,
      rackPermutationShared,
      rackTilesShared,
    ]
  );

  // Worklet version of board hit testing - runs on UI thread
  const findBoardCellAtPositionWorklet = useCallback(
    (x: number, y: number) => {
      'worklet';
      const boardLeft = boardLeftShared.value;
      const boardTop = boardTopShared.value;
      const cellSize = boardCellSizeShared.value;
      const boardSize = boardSizeShared.value;

      if (cellSize <= 0) return null;

      // Check if within board bounds (with small tolerance for edge cases)
      const boardWidth = boardSize * cellSize;
      const boardHeight = boardSize * cellSize;
      const tolerance = 2;

      if (
        x < boardLeft - tolerance ||
        x > boardLeft + boardWidth + tolerance ||
        y < boardTop - tolerance ||
        y > boardTop + boardHeight + tolerance
      ) {
        return null;
      }

      // Calculate cell coordinates (clamp to valid range)
      const relX = Math.max(0, Math.min(x - boardLeft, boardWidth - 0.001));
      const relY = Math.max(0, Math.min(y - boardTop, boardHeight - 0.001));
      const cellX = Math.floor(relX / cellSize);
      const cellY = Math.floor(relY / cellSize);

      // Ensure within valid range
      if (cellX < 0 || cellX >= boardSize || cellY < 0 || cellY >= boardSize) {
        return null;
      }

      // Check if there's a pending tile at this position
      const key = `${cellX},${cellY}`;
      const tileData = boardTilesShared.value[key];
      if (!tileData) return null;

      const [letter, points, isBlank, rackIndex] = tileData;

      return {
        type: 'board' as const,
        x: cellX,
        y: cellY,
        tile: { letter, points, isBlank, rackIndex },
        hitArea: {
          x: boardLeft + cellX * cellSize,
          y: boardTop + cellY * cellSize,
          width: cellSize,
          height: cellSize,
        },
      };
    },
    [
      boardLeftShared,
      boardTopShared,
      boardCellSizeShared,
      boardSizeShared,
      boardTilesShared,
    ]
  );

  // -------------------------------------------------------------------------
  // Hit Testing (JS Thread Versions - for compatibility)
  // -------------------------------------------------------------------------

  // Fast-path hit test for rack tiles - O(1) instead of O(n)
  const findRackTileAtPosition = useCallback(
    (x: number, y: number): DraggableItem | null => {
      const rackLayout = rackLayoutRef.current;
      if (!rackLayout) return null;

      // Check if within rack bounds (with touch tolerance)
      if (
        y < rackLayout.y - TOUCH_TOLERANCE_PX ||
        y > rackLayout.y + rackLayout.height + TOUCH_TOLERANCE_PX ||
        x < rackLayout.x - TOUCH_TOLERANCE_PX ||
        x > rackLayout.x + rackLayout.width + TOUCH_TOLERANCE_PX
      ) {
        return null;
      }

      // Calculate visual slot from position
      const tileSize = Math.min(rackLayout.width, rackLayout.height);
      const slotWidth = rackLayout.slotWidth;
      const relativeX = x - rackLayout.x;
      const visualSlot = Math.floor(relativeX / slotWidth);

      // Check if within tile (with touch tolerance for gaps)
      const posInSlot = relativeX - visualSlot * slotWidth;
      if (
        posInSlot > tileSize + TOUCH_TOLERANCE_PX ||
        visualSlot < 0 ||
        visualSlot >= SLOT_COUNT
      ) {
        // If we're close to a slot boundary, try the adjacent slot
        if (
          visualSlot >= 0 &&
          visualSlot < SLOT_COUNT - 1 &&
          posInSlot > tileSize - TOUCH_TOLERANCE_PX &&
          posInSlot <= slotWidth + TOUCH_TOLERANCE_PX
        ) {
          // Touch is in the gap, try next slot
          const nextSlot = visualSlot + 1;
          const state = useGameStore.getState();
          const currentGameUlid = state.currentGameUlid;
          const permutation = (currentGameUlid &&
            state.gameStates[currentGameUlid]?.rackPermutation) || [
            0, 1, 2, 3, 4, 5, 6,
          ];
          const nextActualRackIndex = permutation[nextSlot];
          if (nextActualRackIndex !== undefined) {
            // Look up the registered draggable for next slot
            const nextDraggable = draggablesRef.current.get(
              `rack-${nextActualRackIndex}`
            );
            if (nextDraggable) {
              return {
                ...nextDraggable,
                hitArea: {
                  x: rackLayout.x + nextSlot * slotWidth,
                  y: rackLayout.y,
                  width: tileSize,
                  height: tileSize,
                },
              };
            }
          }
        }
        return null;
      }

      // Get actual rack index from permutation
      const state = useGameStore.getState();
      const currentGameUlid = state.currentGameUlid;
      const permutation = (currentGameUlid &&
        state.gameStates[currentGameUlid]?.rackPermutation) || [
        0, 1, 2, 3, 4, 5, 6,
      ];
      const actualRackIndex = permutation[visualSlot];
      if (actualRackIndex === undefined) return null;

      // Look up the registered draggable
      const draggable = draggablesRef.current.get(`rack-${actualRackIndex}`);
      if (!draggable) return null;

      // Return with calculated hit area
      return {
        ...draggable,
        hitArea: {
          x: rackLayout.x + visualSlot * slotWidth,
          y: rackLayout.y,
          width: tileSize,
          height: tileSize,
        },
      };
    },
    []
  );

  // Fast-path hit test for board tiles - O(1) instead of O(n)
  const findBoardTileAtPosition = useCallback(
    (x: number, y: number): DraggableItem | null => {
      const boardLayout = boardLayoutRef.current;
      if (!boardLayout) return null;

      // Calculate cell from position
      const cell = getBoardCellFromPosition(x, y, boardLayout);
      if (!cell) return null;

      // Look up the registered draggable for this cell
      const draggable = draggablesRef.current.get(`board-${cell.x}-${cell.y}`);
      if (!draggable) return null;

      // Return with the registered hit area
      return draggable;
    },
    []
  );

  const findDraggableAtPosition = useCallback(
    (x: number, y: number): DraggableItem | null => {
      // Fast-path: try rack first (most common drag source)
      const rackItem = findRackTileAtPosition(x, y);
      if (rackItem) return rackItem;

      // Fast-path: try board tiles
      const boardItem = findBoardTileAtPosition(x, y);
      if (boardItem) return boardItem;

      // Fallback: iterate through all draggables (rarely needed)
      return null;
    },
    [findRackTileAtPosition, findBoardTileAtPosition]
  );

  // -------------------------------------------------------------------------
  // Drag Actions (called from JS thread)
  // -------------------------------------------------------------------------
  const startDragJS = useCallback(
    (
      tile: TileType | PendingTile,
      source: DragSource,
      x: number,
      y: number,
      dragId?: string,
      onDragEnd?: (target: DropTarget, wasDragged: boolean) => boolean
    ) => {
      measureContainerOffset();
      settleAnimationCompleteRef.current = false;
      isDraggingRef.current = true;
      isDraggingShared.value = true;
      currentPositionRef.current = { x, y };
      activeDragRef.current = { id: dragId || '', tile, source, onDragEnd };

      setDragTile(tile);
      setDragSource(source);
      setDragStatus('dragging');

      // Position = CENTER of visual tile (container-relative)
      // x, y are screen coordinates of where the tile center should be
      const offset = containerOffsetRef.current;
      positionX.value = x - offset.x;
      positionY.value = y - offset.y;
      scale.value = 1;
      grabOffsetY.value = withTiming(-BOARD_DRAG_LIFT, {
        duration: LIFT_DURATION,
      });

      // Show floating tile based on source type
      if (source.type === 'rack') {
        draggingRackIndexShared.value = source.rackIndex;
        useGameStore.getState().setRackDragging(true);
      } else {
        // Board tile: set state, position to hide, and signal to show
        // BoardFloatingTile will hide board tile + show floating tile in useLayoutEffect
        setBoardFloatingTile(tile);
        setPendingBoardPosition({ x: source.x, y: source.y });
        setBoardFloatingShouldShow(true);
      }
    },
    [
      measureContainerOffset,
      positionX,
      positionY,
      scale,
      grabOffsetY,
      isDraggingShared,
      draggingRackIndexShared,
      setBoardFloatingTile,
      setPendingBoardPosition,
      setBoardFloatingShouldShow,
    ]
  );

  const updateDragJS = useCallback(
    (x: number, y: number) => {
      currentPositionRef.current = { x, y };
      // Position = CENTER of visual tile = touch point (container-relative)
      const offset = containerOffsetRef.current;
      positionX.value = x - offset.x;
      positionY.value = y - offset.y;
    },
    [positionX, positionY]
  );

  const endDragJS = useCallback(
    (onComplete?: (target: DropTarget) => void): DropTarget => {
      const pos = currentPositionRef.current;
      const source = activeDragRef.current?.source;
      const tile = activeDragRef.current?.tile;
      const dragCallback = activeDragRef.current?.onDragEnd;
      const offset = containerOffsetRef.current;

      // Capture debug info for on-screen overlay
      const captureDebugInfo = (
        cellResult: { x: number; y: number } | null
      ) => {
        if (SHOW_DEBUG_OVERLAY) {
          const info: DebugInfo = {
            timestamp: new Date().toISOString().substr(11, 12),
            dropPosition: { ...pos },
            boardLayout: boardLayoutRef.current
              ? { ...boardLayoutRef.current }
              : null,
            containerOffset: { ...offset },
            cellResult,
            rackLayout: rackLayoutRef.current
              ? { ...rackLayoutRef.current }
              : null,
            sharedValues: {
              boardLeft: boardLeftShared.value,
              boardTop: boardTopShared.value,
              cellSize: boardCellSizeShared.value,
            },
          };
          setDebugInfo((prev) => [info, ...prev].slice(0, 5)); // Keep last 5
        }
      };

      // Helper to convert screen-absolute to container-relative
      const toRelative = (screenPos: { x: number; y: number }) => ({
        x: screenPos.x - offset.x,
        y: screenPos.y - offset.y,
      });

      const finishDrag = (target: DropTarget, animated: boolean = true) => {
        if (!animated) {
          // Show rack tile immediately (rack tile will be marked as 'used' or swap positions)
          draggingRackIndexShared.value = -1;

          isDraggingRef.current = false;
          isDraggingShared.value = false;
          const now = Date.now();
          lastDragEndTimeRef.current = now;
          lastDragEndTimeShared.value = now;
          setDragStatus('idle');
          setDragTile(null);
          setDragSource(null);
          activeDragRef.current = null;
          onComplete?.(target);
          dragCallback?.(target, true);

          // Delay hiding floating tile to allow React to process state updates
          trackTimer(() => {
            boardFloatingOpacity.value = 0;
            scale.value = 1;
            dragSourceShared.value = null;
            setBoardFloatingTile(null);
            setPendingBoardPosition(null);
            setBoardFloatingShouldShow(false);
          }, 50);

          // Delay resetting board position to allow React to update pendingTiles first
          trackTimer(() => {
            draggingBoardPositionShared.value = null;
          }, 150);
          return;
        }

        setDragStatus('settling');
        setSettlingTarget(target);
        // Also set shared value for immediate UI thread hiding (no React delay)
        if (target?.type === 'board') {
          settlingTargetShared.value = { x: target.x, y: target.y };
        }
        if (settleAnimationCompleteRef.current) {
          completeSettleRef.current();
        }
      };

      // A finger over the rack still targets the rack even though the lifted
      // tile may overlap the bottom edge of the board.
      const rackLayout = rackLayoutRef.current;
      const isOverRack =
        rackLayout !== null &&
        pos.x >= rackLayout.x - TOUCH_TOLERANCE_PX &&
        pos.x <= rackLayout.x + rackLayout.width + TOUCH_TOLERANCE_PX &&
        pos.y >= rackLayout.y - TOUCH_TOLERANCE_PX &&
        pos.y <= rackLayout.y + rackLayout.height + TOUCH_TOLERANCE_PX;
      let rackSlotIndex: number | null = null;
      if (rackLayout && isOverRack) {
        rackSlotIndex = getRackSlotFromPosition(
          Math.max(
            rackLayout.x,
            Math.min(pos.x, rackLayout.x + rackLayout.width - 0.001)
          ),
          Math.max(
            rackLayout.y,
            Math.min(pos.y, rackLayout.y + rackLayout.height - 0.001)
          ),
          rackLayout
        );
      }

      // Check board target
      if (boardLayoutRef.current && !isOverRack) {
        const cell = getBoardCellFromPosition(
          pos.x,
          pos.y - BOARD_DRAG_LIFT,
          boardLayoutRef.current
        );
        // Always capture debug info for board drop attempts
        captureDebugInfo(cell);
        if (cell) {
          const target: DropTarget = { type: 'board', ...cell };

          // Target = CENTER of the cell (simple!)
          // const cellCenter = getBoardCellCenter(
          //   cell.x,
          //   cell.y,
          //   boardLayoutRef.current
          // );
          // const targetPos = toRelative(cellCenter);

          // FIX (Jan 2026): Call placement logic SYNCHRONOUSLY to ensure it happens before animation completes.
          //
          // PROBLEM: On real devices (not simulator), tiles would visually snap back to the rack
          // even though placement appeared successful. The issue was that deferring placement
          // via setTimeout caused race conditions where the animation completion callback
          // would run before the tile was added to pendingTiles, or stale closures would
          // capture outdated state.
          //
          // SOLUTION: Call placement synchronously here, before starting the settle animation.
          // This ensures the tile is in pendingTiles before any callbacks fire. React will
          // batch the state updates naturally.
          onComplete?.(target);
          const placementSuccess = dragCallback?.(target, true) ?? true;

          // If placement failed, animate back to rack immediately
          if (!placementSuccess && source?.type === 'rack') {
            animateBackToRack(source.rackIndex, () => {
              isDraggingRef.current = false;
              isDraggingShared.value = false;
              const now = Date.now();
              lastDragEndTimeRef.current = now;
              lastDragEndTimeShared.value = now;
              setDragStatus('idle');
              setDragTile(null);
              setDragSource(null);
              activeDragRef.current = null;
              trackTimer(() => {
                draggingRackIndexShared.value = -1;
                boardFloatingOpacity.value = 0;
                scale.value = 1;
                dragSourceShared.value = null;
                setBoardFloatingTile(null);
                setPendingBoardPosition(null);
                setBoardFloatingShouldShow(false);
              }, 50);
            });
            return null;
          }

          // Set up pending settle ref for animation completion handler
          // NOTE: Animation is already started in the worklet onEnd handler for immediate response
          // We just need to set up the completion handler and state here
          pendingSettleRef.current = {
            target,
            source: source!,
            tile: tile!,
            onComplete: undefined, // Already called above
            dragCallback: undefined, // Already called above
            placementSuccess: placementSuccess, // Already determined
            sessionId: dragSessionIdShared.value,
          };

          // Don't start animation here - worklet already started it
          // Just set the settling target if not already set (worklet should have set it)
          if (!settlingTargetShared.value) {
            settlingTargetShared.value = { x: cell.x, y: cell.y };
          }

          finishDrag(target, true);
          return target;
        }
      }

      // Check rack target
      if (rackLayoutRef.current) {
        const slotIndex = rackSlotIndex;
        if (slotIndex !== null) {
          const target: DropTarget = { type: 'rack', slotIndex };

          if (source?.type === 'rack') {
            // Rack-to-rack swap: animate floating tile to target slot
            // Get the target slot center position
            const targetSlotCenter = getRackSlotCenter(
              slotIndex,
              rackLayoutRef.current
            );
            const targetPos = toRelative(targetSlotCenter);

            // Only call swap callback if not already triggered from worklet
            // (worklet triggers swap immediately for simultaneous animation)
            if (!animationStartedInWorklet.value) {
              onComplete?.(target);
              dragCallback?.(target, true);
            }

            // Set up pending settle for cleanup after animation
            pendingSettleRef.current = {
              target,
              source: source!,
              tile: tile!,
              onComplete: undefined, // Already called above (or in worklet)
              dragCallback: undefined, // Already called above (or in worklet)
              sessionId: dragSessionIdShared.value,
            };

            // Only start animation if not already started in worklet
            // (worklet starts animation immediately for zero bridge delay)
            if (!animationStartedInWorklet.value) {
              positionX.value = withSpring(targetPos.x, SPRING_CONFIG_FAST);
              positionY.value = withSpring(
                targetPos.y,
                SPRING_CONFIG_FAST,
                () => {
                  'worklet';
                  // Animation complete - hide floating tile
                  scheduleOnRN(onSettleComplete);
                }
              );
            }

            finishDrag(target, true);
            return target;
          } else if (source?.type === 'board' && tile && 'rackIndex' in tile) {
            // Board-to-rack: animate to rack slot center
            const tileRackIndex = (tile as PendingTile).rackIndex;
            const state = useGameStore.getState();
            const currentGameUlid = state.currentGameUlid;
            const permutation = (currentGameUlid &&
              state.gameStates[currentGameUlid]?.rackPermutation) || [
              0, 1, 2, 3, 4, 5, 6,
            ];
            const visualSlot = permutation.indexOf(tileRackIndex);

            if (visualSlot !== -1) {
              const slotCenter = getRackSlotCenter(
                visualSlot,
                rackLayoutRef.current
              );
              const targetPos = toRelative(slotCenter);

              if (animationStartedInWorklet.value) {
                // The worklet already animates the tile home. Move it back to
                // the rack in state now; the rack tile stays hidden until the
                // settle completes, then takes over in the same frame.
                onComplete?.(target);
                dragCallback?.(target, true);
                pendingSettleRef.current = {
                  target,
                  source: source!,
                  tile: tile!,
                  onComplete: undefined,
                  dragCallback: undefined,
                  sessionId: dragSessionIdShared.value,
                };
                finishDrag(target, true);
                return target;
              }

              pendingSettleRef.current = {
                target,
                source: source!,
                tile: tile!,
                onComplete,
                dragCallback,
                sessionId: dragSessionIdShared.value,
              };

              animateToRackLook();
              positionX.value = withTiming(targetPos.x, {
                duration: SETTLE_DURATION,
                easing: SETTLE_EASING,
              });
              positionY.value = withTiming(
                targetPos.y,
                { duration: SETTLE_DURATION, easing: SETTLE_EASING },
                () => {
                  'worklet';
                  // For board-to-rack: DON'T hide floating tile here
                  // The rack tile is still "used" until React updates
                  // Let onSettleComplete handle hiding after state updates
                  scheduleOnRN(onSettleComplete);
                }
              );
              finishDrag(target, true);
              return target;
            }
          }

          finishDrag(target, false);
          return target;
        }
      }

      // No valid target - return to source rack slot
      if (source && rackLayoutRef.current) {
        let rackIndex: number | undefined;
        if (source.type === 'rack') {
          rackIndex = source.rackIndex;
        } else if (tile && 'rackIndex' in tile) {
          rackIndex = (tile as PendingTile).rackIndex;
        }

        if (rackIndex !== undefined) {
          const state = useGameStore.getState();
          const currentGameUlid = state.currentGameUlid;
          const permutation = (currentGameUlid &&
            state.gameStates[currentGameUlid]?.rackPermutation) || [
            0, 1, 2, 3, 4, 5, 6,
          ];
          const visualSlot = permutation.indexOf(rackIndex);

          if (visualSlot !== -1) {
            const slotCenter = getRackSlotCenter(
              visualSlot,
              rackLayoutRef.current
            );
            const targetPos = toRelative(slotCenter);

            if (animationStartedInWorklet.value) {
              // Already animating home on the UI thread
              onComplete?.(null);
              dragCallback?.(null, true);
              pendingSettleRef.current = {
                target: null,
                source: source!,
                tile: tile!,
                onComplete: undefined,
                dragCallback: undefined,
                sessionId: dragSessionIdShared.value,
              };
              finishDrag(null, true);
              return null;
            }

            pendingSettleRef.current = {
              target: null,
              source: source!,
              tile: tile!,
              onComplete,
              dragCallback,
              sessionId: dragSessionIdShared.value,
            };

            animateToRackLook();
            positionX.value = withTiming(targetPos.x, {
              duration: SETTLE_DURATION,
              easing: SETTLE_EASING,
            });
            positionY.value = withTiming(
              targetPos.y,
              { duration: SETTLE_DURATION, easing: SETTLE_EASING },
              () => {
                'worklet';
                // For returning to rack: DON'T hide floating tile here
                // If source was board, rack tile is "used" until React updates
                // Let onSettleComplete handle hiding after state updates
                scheduleOnRN(onSettleComplete);
              }
            );
            finishDrag(null, true);
            return null;
          }
        }
      }

      // Fallback: just hide
      finishDrag(null, false);
      return null;
    },
    // Omitted deps (refs, useState setters, useSharedValue handles) are all
    // stable across renders, so they don't affect this callback's identity.
    // Adding them would be churn without behavior change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      positionX,
      positionY,
      scale,
      boardFloatingOpacity,
      draggingRackIndexShared,
      draggingBoardPositionShared,
      settlingTargetShared,
      setBoardFloatingTile,
      setPendingBoardPosition,
      setBoardFloatingShouldShow,
    ]
  );

  // Ref to hold completeSettleFromRef for stable worklet access
  const completeSettleRef = useRef<() => void>(() => {});

  // Helper to animate tile back to rack slot
  const animateBackToRack = useCallback(
    (rackIndex: number, onComplete: () => void) => {
      const rackLayout = rackLayoutRef.current;
      const offset = containerOffsetRef.current;

      if (!rackLayout) {
        onComplete();
        return;
      }

      const state = useGameStore.getState();
      const currentGameUlid = state.currentGameUlid;
      const permutation = (currentGameUlid &&
        state.gameStates[currentGameUlid]?.rackPermutation) || [
        0, 1, 2, 3, 4, 5, 6,
      ];
      const visualSlot = permutation.indexOf(rackIndex);

      if (visualSlot === -1) {
        onComplete();
        return;
      }

      // Target = CENTER of the rack slot
      const slotCenter = getRackSlotCenter(visualSlot, rackLayout);
      const targetX = slotCenter.x - offset.x;
      const targetY = slotCenter.y - offset.y;

      // Animate back to rack
      // NOTE: Don't set draggingRackIndexShared = -1 here!
      // resetState's setTimeout will do it AFTER React updates the rack tile visibility.
      // This prevents a flash where neither floating tile nor rack tile is visible.
      positionX.value = withTiming(targetX, {
        duration: SETTLE_DURATION,
        easing: SETTLE_EASING,
      });
      scale.value = withTiming(
        Math.min(rackLayout.width, rackLayout.height) / TILE_SIZE,
        {
          duration: SETTLE_DURATION,
          easing: SETTLE_EASING,
        }
      );
      // Back to the rack look, so the rack tile takes over seamlessly
      liftProgress.value = withTiming(0, {
        duration: SETTLE_DURATION,
        easing: SETTLE_EASING,
      });
      positionY.value = withTiming(
        targetY,
        { duration: SETTLE_DURATION, easing: SETTLE_EASING },
        () => {
          'worklet';
          scheduleOnRN(onComplete);
        }
      );
    },
    // Omitted deps (refs, useState setters, useSharedValue handles) are all
    // stable across renders, so they don't affect this callback's identity.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [positionX, positionY, scale, draggingRackIndexShared]
  );

  // Stable settle completion handler that reads from ref (prevents GC issues on real devices)
  // Note: UI thread work (draggingRackIndexShared) is done in worklets before this is called
  const completeSettleFromRef = useCallback(() => {
    const pending = pendingSettleRef.current;
    // The UI animation can finish before RN processes the drop. Wait for
    // finishDrag to publish the target before swapping the floating tile.
    settleAnimationCompleteRef.current = true;
    if (!pending) return;
    pendingSettleRef.current = null;

    // Check if a new drag started since this settle was initiated
    // If so, don't reset isDraggingShared (it belongs to the new drag)
    const pendingSessionId = pending?.sessionId ?? -1;
    const currentSessionId = dragSessionIdShared.value;
    const isStaleCallback =
      pendingSessionId !== currentSessionId && currentSessionId > 0;

    // If this is a stale callback (new drag already started), skip ALL cleanup
    // The new drag has taken ownership of all shared values
    if (isStaleCallback) {
      return;
    }

    // Helper to reset all JS state
    const resetState = () => {
      isDraggingRef.current = false;
      isDraggingShared.value = false;
      draggingRackIndexShared.value = -1;
      setDragStatus('idle');
      setDragSource(null);

      const now = Date.now();
      lastDragEndTimeRef.current = now;
      lastDragEndTimeShared.value = now;

      // Hide floating tile AND show board tile in the SAME FRAME
      // Both are shared value updates, so they happen on UI thread simultaneously
      // This prevents any flash (double-tile or no-tile)
      settlingTargetShared.value = null; // Shows board tile
      boardFloatingOpacity.value = 0; // Hides floating tile
      scale.value = 1;

      // Note: Keep dragTile populated until setTimeout - see below
      setSettlingTarget(null);
      activeDragRef.current = null;

      // Delay clearing tile data to allow React to process state updates
      trackTimer(() => {
        dragSourceShared.value = null;
        setDragTile(null);
        setBoardFloatingTile(null);
        setPendingBoardPosition(null);
        setBoardFloatingShouldShow(false);
      }, 16);

      // Delay resetting board position to allow React to update pendingTiles first
      // This prevents a flash where the tile briefly shows on the board before being removed
      trackTimer(() => {
        draggingBoardPositionShared.value = null;
      }, 50);
    };

    if (!pending) {
      resetState();
      return;
    }

    // Check placement result
    // For board targets, callbacks were called via setTimeout in endDragJS
    // For other targets, we call them here
    const hasCallbacks = pending.onComplete || pending.dragCallback;
    let success = pending.placementSuccess ?? true; // Default to true if not set

    if (hasCallbacks) {
      // Non-board target - call callbacks now
      pending.onComplete?.(pending.target);
      success = pending.dragCallback?.(pending.target, true) ?? true;
    }

    // Update debug info with placement result
    if (SHOW_DEBUG_OVERLAY) {
      setDebugInfo((prev) => {
        if (prev.length === 0) return prev;
        const first = prev[0];
        if (!first) return prev;
        const updated: DebugInfo[] = [
          {
            timestamp: first.timestamp,
            dropPosition: first.dropPosition,
            boardLayout: first.boardLayout,
            containerOffset: first.containerOffset,
            cellResult: first.cellResult,
            rackLayout: first.rackLayout,
            sharedValues: first.sharedValues,
            placementResult: success ? 'success' : 'failed',
            failReason: success
              ? undefined
              : 'placement callback returned false',
          },
          ...prev.slice(1),
        ];
        return updated;
      });
    }

    if (!success && pending.source?.type === 'rack') {
      // Placement failed - animate back to rack
      animateBackToRack(pending.source.rackIndex, resetState);
      return;
    }

    // Placement succeeded - reset state
    resetState();
    // Omitted deps (refs, useState setters, useSharedValue handles, and the
    // stable animateBackToRack callback) don't affect this callback's identity.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    boardFloatingOpacity,
    scale,
    isDraggingShared,
    dragSessionIdShared,
    draggingBoardPositionShared,
    draggingRackIndexShared,
    animateBackToRack,
    setBoardFloatingTile,
    setPendingBoardPosition,
    setBoardFloatingShouldShow,
  ]);

  // Keep ref in sync
  useEffect(() => {
    completeSettleRef.current = completeSettleFromRef;
  }, [completeSettleFromRef]);

  // Stable wrapper for worklet callbacks (never changes reference)
  const onSettleComplete = useCallback(() => {
    completeSettleRef.current();
  }, []);

  // Sync permutation to Zustand for persistence (called from worklet via scheduleOnRN)
  const syncPermutationToZustand = useCallback((perm: number[]) => {
    useGameStore.getState().setRackPermutation(perm);
  }, []);

  // Worklet function to insert a rack tile at a new slot - runs entirely on UI thread for instant animation
  const insertRackTileWorklet = useCallback(
    (sourceActualIndex: number, targetVisualSlot: number) => {
      'worklet';
      const perm = [...rackPermutationShared.value];
      const sourceVisualSlot = perm.indexOf(sourceActualIndex);
      if (sourceVisualSlot === -1 || sourceVisualSlot === targetVisualSlot)
        return;

      // Remove the tile from its current slot and insert it at the target,
      // shifting the tiles in between to make room (drag-to-reorder).
      const moved = perm.splice(sourceVisualSlot, 1)[0]!;
      perm.splice(targetVisualSlot, 0, moved);

      rackPermutationShared.value = perm;

      // Sync to Zustand for persistence (deferred to JS thread)
      scheduleOnRN(syncPermutationToZustand, perm);
    },
    [rackPermutationShared, syncPermutationToZustand]
  );

  // Worklet function to shuffle rack tiles - runs entirely on UI thread for instant animation
  const shuffleRackWorklet = useCallback(() => {
    'worklet';
    const perm = [...rackPermutationShared.value];
    // Fisher-Yates shuffle
    for (let i = perm.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const temp = perm[i]!;
      perm[i] = perm[j]!;
      perm[j] = temp;
    }
    rackPermutationShared.value = perm;

    // Sync to Zustand for persistence (deferred to JS thread)
    scheduleOnRN(syncPermutationToZustand, perm);
  }, [rackPermutationShared, syncPermutationToZustand]);

  // JS-callable function to update permutation (for shuffle with filledIndices)
  // Updates shared value immediately for instant animation, then syncs to Zustand
  const setRackPermutation = useCallback(
    (permutation: number[]) => {
      rackPermutationShared.value = permutation;
      syncPermutationToZustand(permutation);
    },
    [rackPermutationShared, syncPermutationToZustand]
  );

  // -------------------------------------------------------------------------
  // Web API (for pointer events)
  // -------------------------------------------------------------------------
  const startDragFromRack = useCallback(
    (tile: TileType, rackIndex: number, x: number, y: number) => {
      startDragJS(tile, { type: 'rack', rackIndex }, x, y);
    },
    [startDragJS]
  );

  const startDragFromBoard = useCallback(
    (
      tile: PendingTile,
      boardX: number,
      boardY: number,
      x: number,
      y: number
    ) => {
      startDragJS(tile, { type: 'board', x: boardX, y: boardY }, x, y);
    },
    [startDragJS]
  );

  const updateDrag = useCallback(
    (x: number, y: number) => {
      updateDragJS(x, y);
    },
    [updateDragJS]
  );

  const endDrag = useCallback(
    (onComplete?: (target: DropTarget) => void): DropTarget => {
      return endDragJS(onComplete);
    },
    [endDragJS]
  );

  // -------------------------------------------------------------------------
  // Recall Animation
  // -------------------------------------------------------------------------

  // Stable recall completion handler that reads from ref (prevents GC on real devices)
  const finishRecallFromRef = useCallback(() => {
    const onComplete = pendingRecallCompleteRef.current;
    pendingRecallCompleteRef.current = null;

    // IMPORTANT: Call onComplete FIRST to update game state (clears pendingTiles)
    // This ensures isUsed becomes false before we hide the recalling tiles
    onComplete?.();

    // Reset dragging rack index so tiles show via immediateHideStyle
    draggingRackIndexShared.value = -1;

    // Delay clearing recalling state to allow React to update isUsed first
    // Otherwise tiles briefly disappear because isBeingRecalled is false but isUsed is still true
    trackTimer(() => {
      setRecallingTiles([]);
      setRecallingRackIndices([]);
      setRecallingBoardPositions([]);
      // Clear shared values after React state is cleared
      recallingRackIndicesShared.value = [];
      recallingBoardPositionsShared.value = [];
    }, 50);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recallingRackIndicesShared, recallingBoardPositionsShared]);

  // Ref to hold finishRecallFromRef for stable worklet access
  const finishRecallRef = useRef<() => void>(() => {});

  useEffect(() => {
    finishRecallRef.current = finishRecallFromRef;
  }, [finishRecallFromRef]);

  // Stable wrapper for worklet callbacks (never changes reference)
  const onRecallComplete = useCallback(() => {
    finishRecallRef.current();
  }, []);

  const startRecallAnimation = useCallback(
    (
      tiles: (TileType & {
        x: number;
        y: number;
        rackIndex: number;
        visualSlot: number;
      })[],
      onStart: () => void,
      onComplete: () => void
    ) => {
      const boardLayout = boardLayoutRef.current;
      const rackLayout = rackLayoutRef.current;
      const offset = containerOffsetRef.current;

      if (tiles.length === 0 || !boardLayout || !rackLayout) {
        onStart();
        onComplete();
        return;
      }

      // Helper to convert screen-absolute to container-relative
      const toRelative = (screenPos: { x: number; y: number }) => ({
        x: screenPos.x - offset.x,
        y: screenPos.y - offset.y,
      });

      // Set shared values FIRST for immediate UI thread update (prevents flash)
      // This hides the tiles instantly on the UI thread without waiting for React
      recallingRackIndicesShared.value = tiles.map((t) => t.rackIndex);
      recallingBoardPositionsShared.value = tiles.map((t) => ({
        x: t.x,
        y: t.y,
      }));

      // Create animation data (all positions are CENTER-based)
      const startScale = boardLayout.cellSize / TILE_SIZE;
      const recallData: RecallingTile[] = tiles.map((t) => {
        const registrationId = `board-${t.x}-${t.y}`;
        const registration = draggablesRef.current.get(registrationId);

        let startCenter: { x: number; y: number };
        if (registration) {
          // Registration hitArea is in screen coordinates - get center
          startCenter = toRelative({
            x: registration.hitArea.x + registration.hitArea.width / 2,
            y: registration.hitArea.y + registration.hitArea.height / 2,
          });
        } else {
          startCenter = toRelative(getBoardCellCenter(t.x, t.y, boardLayout));
        }

        const endCenter = toRelative(
          getRackSlotCenter(t.visualSlot, rackLayout)
        );

        return {
          tile: { letter: t.letter, points: t.points, isBlank: t.isBlank },
          startX: startCenter.x,
          startY: startCenter.y,
          endX: endCenter.x,
          endY: endCenter.y,
          startScale,
          endScale: Math.min(rackLayout.width, rackLayout.height) / TILE_SIZE,
        };
      });

      // Store callback in ref before animation (prevents GC on real devices)
      pendingRecallCompleteRef.current = onComplete;

      // Render the animated tiles FIRST (before any heavy state updates)
      setRecallingTiles(recallData);

      // Start animation on UI thread
      recallProgress.value = 0;
      recallProgress.value = withTiming(
        1,
        {
          duration: RECALL_DURATION,
          easing: Easing.out(Easing.cubic),
        },
        () => {
          scheduleOnRN(onRecallComplete);
        }
      );

      // Defer onStart and other state updates to next frame
      // This lets React render the animated tiles first, then update game state
      // (which triggers score bubble fade-out and tile color changes)
      requestAnimationFrame(() => {
        onStart();
        setRecallingRackIndices(tiles.map((t) => t.rackIndex));
        setRecallingBoardPositions(tiles.map((t) => ({ x: t.x, y: t.y })));
      });
    },
    [
      recallProgress,
      onRecallComplete,
      recallingRackIndicesShared,
      recallingBoardPositionsShared,
    ]
  );

  // -------------------------------------------------------------------------
  // Gesture Handler Callbacks
  // -------------------------------------------------------------------------
  const handleGestureStart = useCallback(
    (x: number, y: number) => {
      // Check cooldown on JS thread
      const now = Date.now();
      if (now - lastDragEndTimeRef.current < DRAG_COOLDOWN_MS) {
        return;
      }

      const draggable = findDraggableAtPosition(x, y);
      if (draggable) {
        startDragJS(
          draggable.tile,
          draggable.source,
          x,
          y,
          draggable.id,
          draggable.onDragEnd
        );
      }
    },
    [findDraggableAtPosition, startDragJS]
  );

  const updatePositionRefCallback = useCallback((x: number, y: number) => {
    currentPositionRef.current = { x, y };
  }, []);

  const handleGestureEnd = useCallback(() => {
    endDragJS();
  }, [endDragJS]);

  // Worklet drag start callback - updates JS state asynchronously (non-blocking)
  const onWorkletDragStart = useCallback(
    (
      source: DragSource,
      tile: TileType | (TileType & { x: number; y: number; rackIndex: number })
    ) => {
      // Measure where the board sits right now, so the drop animation aims
      // at the right spot even if the screen moved since the last measurement
      measureContainerOffset();
      settleAnimationCompleteRef.current = false;

      // Update React state for UI re-renders
      setDragTile(tile);
      setDragSource(source);
      setDragStatus('dragging');

      // For board drags, set the tile content, position to hide, and signal to show
      // BoardFloatingTile will hide board tile + show floating tile in useLayoutEffect
      if (source.type === 'board') {
        setBoardFloatingTile(tile);
        setPendingBoardPosition({ x: source.x, y: source.y });
        setBoardFloatingShouldShow(true);
      }

      // Update refs for JS-side operations
      currentPositionRef.current = { x: 0, y: 0 };
      isDraggingRef.current = true;
      activeDragRef.current = {
        id:
          source.type === 'rack'
            ? `rack-${source.rackIndex}`
            : `board-${source.x}-${source.y}`,
        tile,
        source,
        onDragEnd: (target: DropTarget, wasDragged: boolean): boolean => {
          const callback = draggablesRef.current.get(
            source.type === 'rack'
              ? `rack-${source.rackIndex}`
              : `board-${source.x}-${source.y}`
          )?.onDragEnd;
          return callback?.(target, wasDragged) ?? true;
        },
      };

      // Prevent rack shuffle during drag
      if (source.type === 'rack') {
        useGameStore.getState().setRackDragging(true);
      }
    },
    [
      measureContainerOffset,
      setDragTile,
      setDragSource,
      setDragStatus,
      setBoardFloatingTile,
      setPendingBoardPosition,
      setBoardFloatingShouldShow,
    ]
  );

  // Sync handler refs for worklet access
  useEffect(() => {
    handleGestureStartRef.current = handleGestureStart;
  }, [handleGestureStart]);

  useEffect(() => {
    handleGestureEndRef.current = handleGestureEnd;
  }, [handleGestureEnd]);

  useEffect(() => {
    updatePositionRefFn.current = updatePositionRefCallback;
  }, [updatePositionRefCallback]);

  // Stable wrapper functions for scheduleOnRN (refs don't work directly)
  const onGestureStart = useCallback((x: number, y: number) => {
    handleGestureStartRef.current(x, y);
  }, []);

  // const onGestureEnd = useCallback(() => {
  //   handleGestureEndRef.current();
  // }, []);

  const onGestureEndWithPosition = useCallback((x: number, y: number) => {
    // Update position ref for drop target calculation
    currentPositionRef.current = { x, y };
    // Call the normal end drag logic
    handleGestureEndRef.current();
  }, []);

  // const onPositionUpdate = useCallback((x: number, y: number) => {
  //   updatePositionRefFn.current(x, y);
  // }, []);

  // -------------------------------------------------------------------------
  // Native Gesture Handler (Gesture API)
  // -------------------------------------------------------------------------
  //
  // IMPORTANT: We use event.absoluteX/absoluteY instead of calculating coordinates
  // from event.x + containerOffset. On real iOS devices with New Architecture (Fabric),
  // measureInWindow returns coordinates in a different system than relative gesture
  // coordinates, causing tiles to snap back when dropped. absoluteX/absoluteY gives
  // reliable window-relative coordinates that match measureInWindow on all devices.
  // See: https://github.com/facebook/react-native/issues/48425

  // Re-measure the container when the game changes, with a few delays to
  // catch its position after navigation animations
  useEffect(() => {
    if (!currentGameUlid) {
      return;
    }

    measureContainerOffset();
    const timers = [100, 300, 500].map((delay) =>
      setTimeout(measureContainerOffset, delay)
    );

    return () => timers.forEach(clearTimeout);
  }, [currentGameUlid, measureContainerOffset]);

  // Edge threshold for iOS swipe-back gesture (in pixels from left edge)
  const EDGE_THRESHOLD = 20;
  // Track if touch started near edge (to fail gesture on first move)
  const touchStartedNearEdge = useSharedValue(false);
  // Track if touch started on rack (to activate immediately)
  const touchStartedOnRack = useSharedValue(false);

  // Track if touch started below rack (in button area) - should fail gesture
  const touchStartedBelowRack = useSharedValue(false);
  // Track if gesture was activated immediately in onTouchesDown
  const activatedImmediately = useSharedValue(false);
  // Store touch coordinates from onTouchesDown to use in onStart
  // (pan gesture's onStart absoluteX/Y can differ from the original touch)
  const touchDownX = useSharedValue(0);
  const touchDownY = useSharedValue(0);

  const panGesture = Gesture.Pan()
    .minDistance(DRAG_ACTIVATION_DISTANCE)
    .maxPointers(1)
    .manualActivation(true)
    .onTouchesDown((event, stateManager) => {
      'worklet';
      // Use changedTouches to get the newly added touch, not allTouches
      // which would return an older touch if multiple fingers are down
      const touch = event.changedTouches[0];
      if (!touch) return;

      // Only process the first touch - if this is a subsequent touch, ignore it
      // Note: numberOfTouches includes the new touch, so first touch = 1
      if (event.numberOfTouches > 1) {
        // This is a second (or later) finger touching down, ignore it
        return;
      }

      // Use absoluteX/absoluteY for reliable screen coordinates on real devices
      // This bypasses measureInWindow issues with New Architecture (Fabric)
      const touchX = touch.absoluteX;
      const touchY = touch.absoluteY;

      debugLog('onTouchesDown', {
        absoluteX: touchX,
        absoluteY: touchY,
        relativeX: touch.x,
        relativeY: touch.y,
        rackBounds: {
          top: rackTopShared.value,
          bottom: rackBottomShared.value,
          left: rackLeftShared.value,
          width: rackWidthShared.value,
        },
      });

      // Check if touch is on the rack area (with tolerance for better hit detection)
      const rackLayoutMeasured = rackBottomShared.value > rackTopShared.value;
      const isOnRack =
        rackLayoutMeasured &&
        touchY >= rackTopShared.value - TOUCH_TOLERANCE_PX &&
        touchY <= rackBottomShared.value + TOUCH_TOLERANCE_PX &&
        touchX >= rackLeftShared.value - TOUCH_TOLERANCE_PX &&
        touchX <=
          rackLeftShared.value + rackWidthShared.value + TOUCH_TOLERANCE_PX;
      touchStartedOnRack.value = isOnRack;

      // Check if touch is below the rack (button area) - use original bounds for buttons
      const isBelowRack =
        rackLayoutMeasured &&
        touchY > rackBottomShared.value + TOUCH_TOLERANCE_PX;
      touchStartedBelowRack.value = isBelowRack;

      // Check if touch starts near left edge (for iOS swipe-back)
      // But NOT if on the rack - rack touches are always for tile dragging
      touchStartedNearEdge.value = !isOnRack && touchX < EDGE_THRESHOLD;

      // Fail immediately for touches below rack (button area) to allow button presses
      if (isBelowRack) {
        stateManager.fail();
        return;
      }

      // In swap mode, fail immediately for rack touches to allow tap handling
      if (isOnRack && isSwapModeShared.value) {
        stateManager.fail();
        return;
      }

      // Store touch coordinates for use in onStart
      // (pan gesture's absoluteX/Y can differ from original touch position)
      touchDownX.value = touchX;
      touchDownY.value = touchY;

      // Activate immediately for rack touches only
      // Board touches will activate on first move (onTouchesMove) to allow taps on ScoreBar
      activatedImmediately.value = isOnRack;
      if (isOnRack) {
        stateManager.activate();
      }
    })
    .onTouchesMove((event, stateManager) => {
      'worklet';
      // If touch started below rack (button area), fail to allow button presses
      if (touchStartedBelowRack.value) {
        stateManager.fail();
        return;
      }

      // If in swap mode and touch started on rack, fail to allow tap handling
      if (isSwapModeShared.value && touchStartedOnRack.value) {
        stateManager.fail();
        return;
      }

      // If touch started near edge, fail to allow iOS swipe-back
      if (touchStartedNearEdge.value) {
        stateManager.fail();
        return;
      }
      // Retry even for rack touches: native may still be undetermined when
      // onTouchesDown requests activation, so that request can be ignored.
      stateManager.activate();
    })
    .onStart((event) => {
      'worklet';
      // Check cooldown on UI thread
      const now = Date.now();
      const timeSinceLastDrag = now - lastDragEndTimeShared.value;

      if (timeSinceLastDrag < DRAG_COOLDOWN_MS) {
        return;
      }

      // A new drag owns all animations from here on
      animationStartedInWorklet.value = false;

      // Use stored touch coordinates from onTouchesDown for hit testing
      // This ensures we test against where the user originally touched, not where
      // their finger is now (which may have moved before onStart fired, especially
      // for board touches that activate on move instead of immediately)
      const screenX = touchDownX.value;
      const screenY = touchDownY.value;

      debugLog('onStart', {
        storedX: screenX,
        storedY: screenY,
        eventAbsoluteX: event.absoluteX,
        eventAbsoluteY: event.absoluteY,
        activatedImmediately: activatedImmediately.value,
        relativeX: event.x,
        relativeY: event.y,
        boardBounds: {
          left: boardLeftShared.value,
          top: boardTopShared.value,
          cellSize: boardCellSizeShared.value,
        },
      });

      // Try rack hit testing first (most common)
      let rackHit = findRackTileAtPositionWorklet(screenX, screenY);

      // If no direct rack hit, try with expanded search area for better reliability
      if (!rackHit) {
        // Try slightly offset positions around the touch point
        const searchOffsets = [
          [-TOUCH_TOLERANCE_PX, 0],
          [TOUCH_TOLERANCE_PX, 0],
          [0, -TOUCH_TOLERANCE_PX],
          [0, TOUCH_TOLERANCE_PX],
          [-TOUCH_TOLERANCE_PX, -TOUCH_TOLERANCE_PX],
          [TOUCH_TOLERANCE_PX, TOUCH_TOLERANCE_PX],
        ];

        for (const [dx, dy] of searchOffsets) {
          if (dx !== undefined && dy !== undefined) {
            rackHit = findRackTileAtPositionWorklet(screenX + dx, screenY + dy);
            if (rackHit) break;
          }
        }
      }

      if (rackHit) {
        debugLog('rackHit found', {
          rackIndex: rackHit.rackIndex,
          tile: rackHit.tile.letter,
          hitArea: rackHit.hitArea,
        });

        // Start rack drag on UI thread
        dragSessionIdShared.value = dragSessionIdShared.value + 1; // New drag session
        isDraggingShared.value = true;
        dragTileShared.value = [
          rackHit.tile.letter,
          rackHit.tile.points,
          rackHit.tile.isBlank,
        ];
        dragSourceShared.value = { type: 'rack', rackIndex: rackHit.rackIndex };

        // Position = CENTER of tile (hitArea is top-left, add half tile size)
        // Use container-relative coords (event.x/y) with offset from touch to tile center
        const tileCenterX = rackHit.hitArea.x + rackHit.hitArea.width / 2;
        const tileCenterY = rackHit.hitArea.y + rackHit.hitArea.height / 2;
        positionX.value = event.x;
        positionY.value = event.y;
        // Start where the tile is, then glide its center under the finger
        grabOffsetX.value = tileCenterX - screenX;
        grabOffsetY.value = tileCenterY - screenY;
        grabOffsetX.value = withTiming(0, { duration: LIFT_DURATION });
        grabOffsetY.value = withTiming(-BOARD_DRAG_LIFT, {
          duration: LIFT_DURATION,
        });
        // Lift it straight away so the pickup is visible before any movement
        scale.value = rackHit.hitArea.height / TILE_SIZE;
        scale.value = withSpring(LIFT_SCALE, LIFT_SPRING);
        liftProgress.value = 0;
        liftProgress.value = withTiming(1, { duration: LIFT_DURATION });

        // Hide rack tile immediately AND show floating tile
        draggingRackIndexShared.value = rackHit.rackIndex;

        // Update JS state asynchronously (non-blocking)
        scheduleOnRN(
          onWorkletDragStart,
          { type: 'rack', rackIndex: rackHit.rackIndex },
          rackHit.tile
        );
        return;
      }

      // Try board hit testing
      let boardHit = findBoardCellAtPositionWorklet(screenX, screenY);

      // If no direct board hit, try with expanded search area for better reliability
      if (!boardHit) {
        const searchOffsets = [
          [-TOUCH_TOLERANCE_PX, 0],
          [TOUCH_TOLERANCE_PX, 0],
          [0, -TOUCH_TOLERANCE_PX],
          [0, TOUCH_TOLERANCE_PX],
        ];

        for (const [dx, dy] of searchOffsets) {
          if (dx !== undefined && dy !== undefined) {
            boardHit = findBoardCellAtPositionWorklet(
              screenX + dx,
              screenY + dy
            );
            if (boardHit) break;
          }
        }
      }

      if (boardHit) {
        // Start board drag on UI thread
        dragSessionIdShared.value = dragSessionIdShared.value + 1; // New drag session
        isDraggingShared.value = true;
        dragTileShared.value = [
          boardHit.tile.letter,
          boardHit.tile.points,
          boardHit.tile.isBlank,
        ];
        dragSourceShared.value = {
          type: 'board',
          x: boardHit.x,
          y: boardHit.y,
        };

        // Position = CENTER of cell (hitArea is top-left, add half cell size)
        const cellSize = boardCellSizeShared.value;
        const cellCenterX = boardHit.hitArea.x + cellSize / 2;
        const cellCenterY = boardHit.hitArea.y + cellSize / 2;
        positionX.value = event.x;
        positionY.value = event.y;
        // Start exactly on the cell, then glide under the finger and grow
        grabOffsetX.value = cellCenterX - screenX;
        grabOffsetY.value = cellCenterY - screenY;
        grabOffsetX.value = withTiming(0, { duration: LIFT_DURATION });
        grabOffsetY.value = withTiming(-BOARD_DRAG_LIFT, {
          duration: LIFT_DURATION,
        });
        scale.value = cellSize / TILE_SIZE;
        scale.value = withSpring(LIFT_SCALE, LIFT_SPRING);
        // Already a pending tile, so it keeps that look
        liftProgress.value = 1;

        // Hide board tile AND show floating tile immediately on UI thread
        // Use RackFloatingTile (which is pre-rendered with content) via the tile's rackIndex
        draggingBoardPositionShared.value = { x: boardHit.x, y: boardHit.y };
        draggingRackIndexShared.value = boardHit.tile.rackIndex;

        // Update JS state asynchronously (non-blocking)
        scheduleOnRN(
          onWorkletDragStart,
          { type: 'board', x: boardHit.x, y: boardHit.y },
          { ...boardHit.tile, x: boardHit.x, y: boardHit.y }
        );
        return;
      }

      // Fallback to JS hit testing if worklets don't find anything
      scheduleOnRN(onGestureStart, screenX, screenY);
    })
    .onUpdate((event) => {
      'worklet';
      if (!isDraggingShared.value) return;

      // Position = touch point (center of tile follows finger)
      positionX.value = event.x;
      positionY.value = event.y;
    })
    .onEnd((event) => {
      'worklet';
      if (!isDraggingShared.value) {
        return;
      }

      // Mark as not dragging FIRST to prevent onFinalize from also firing
      isDraggingShared.value = false;

      // Update shared drag end time for cooldown
      lastDragEndTimeShared.value = Date.now();

      // A very quick drop can happen before the pickup glide finished
      grabOffsetX.value = withTiming(0, {
        duration: SETTLE_DURATION,
        easing: SETTLE_EASING,
      });
      grabOffsetY.value = withTiming(0, {
        duration: SETTLE_DURATION,
        easing: SETTLE_EASING,
      });

      // Use absoluteX/absoluteY for reliable screen coordinates on real devices
      const screenX = event.absoluteX;
      const screenY = event.absoluteY;

      debugLog('onEnd', {
        absoluteX: screenX,
        absoluteY: screenY,
        relativeX: event.x,
        relativeY: event.y,
      });

      // Start animation immediately on UI thread to eliminate bridge delay.
      // Decode the board drop with the same edge policy as JS placement.
      const boardLeft = boardLeftShared.value;
      const boardTop = boardTopShared.value;
      const cellSize = boardCellSizeShared.value;
      const boardSize = boardSizeShared.value;

      const isOverRack =
        screenX >= rackLeftShared.value - TOUCH_TOLERANCE_PX &&
        screenX <=
          rackLeftShared.value + rackWidthShared.value + TOUCH_TOLERANCE_PX &&
        screenY >= rackTopShared.value - TOUCH_TOLERANCE_PX &&
        screenY <= rackBottomShared.value + TOUCH_TOLERANCE_PX;

      if (cellSize > 0 && !isOverRack) {
        const boardWidth = boardSize * cellSize;
        const boardHeight = boardSize * cellSize;
        const cell = getBoardCellFromPosition(
          screenX,
          screenY - BOARD_DRAG_LIFT,
          {
            x: boardLeft,
            y: boardTop,
            width: boardWidth,
            height: boardHeight,
            cellSize,
          }
        );

        if (cell) {
          const { x: cellX, y: cellY } = cell;

          // Calculate cell center (target position)
          const targetX =
            boardLeft +
            cellX * cellSize +
            cellSize / 2 -
            containerOffsetX.value;
          const targetY =
            boardTop + cellY * cellSize + cellSize / 2 - containerOffsetY.value;

          // Hide target cell during animation (prevents flash/double tile)
          settlingTargetShared.value = { x: cellX, y: cellY };

          // Start animation immediately (no bridge delay!)
          positionX.value = withTiming(targetX, {
            duration: SETTLE_DURATION,
            easing: SETTLE_EASING,
          });
          scale.value = withTiming(cellSize / TILE_SIZE, {
            duration: SETTLE_DURATION,
            easing: SETTLE_EASING,
          });
          // Add completion callback to Y animation
          positionY.value = withTiming(
            targetY,
            { duration: SETTLE_DURATION, easing: SETTLE_EASING },
            () => {
              'worklet';
              // Let the JS side swap the floating tile for the board tile: it
              // runs after React has rendered the placed tile, so the cell
              // never shows empty while the board is still re-rendering
              scheduleOnRN(onSettleComplete);
            }
          );
        }
      }

      // Check for rack-to-rack swap - start animation immediately on UI thread
      const sourceType = dragSourceShared.value?.type;
      if (sourceType === 'rack') {
        const rackLeft = rackLeftShared.value;
        const rackTop = rackTopShared.value;
        const rackBottom = rackBottomShared.value;
        const rackWidth = rackWidthShared.value;

        // Check if drop is within rack bounds (with tolerance)
        if (
          screenX >= rackLeft - TOUCH_TOLERANCE_PX &&
          screenX <= rackLeft + rackWidth + TOUCH_TOLERANCE_PX &&
          screenY >= rackTop - TOUCH_TOLERANCE_PX &&
          screenY <= rackBottom + TOUCH_TOLERANCE_PX
        ) {
          // Calculate target slot
          const tileSize = Math.min(rackWidth, rackBottom - rackTop);
          const slotWidth = (rackWidth - tileSize) / (SLOT_COUNT - 1);
          const relativeX = screenX - rackLeft;
          const targetSlot = Math.max(
            0,
            Math.min(SLOT_COUNT - 1, Math.floor(relativeX / slotWidth))
          );

          // Calculate target slot center position (relative to container)
          const targetCenterX =
            rackLeft +
            targetSlot * slotWidth +
            tileSize / 2 -
            containerOffsetX.value;
          const targetCenterY = rackTop + tileSize / 2 - containerOffsetY.value;

          // Mark that animation started in worklet (JS side should skip animation)
          animationStartedInWorklet.value = true;

          // Trigger the insert immediately on UI thread so the dragged tile and the shifting tiles animate together
          const sourceRackIndex = dragSourceShared.value?.rackIndex;
          if (sourceRackIndex !== undefined) {
            insertRackTileWorklet(sourceRackIndex, targetSlot);
          }

          // Start animation immediately (no bridge delay!)
          scale.value = withSpring(tileSize / TILE_SIZE, SPRING_CONFIG_FAST);
          liftProgress.value = withTiming(0, {
            duration: SETTLE_DURATION,
            easing: SETTLE_EASING,
          });
          positionX.value = withSpring(targetCenterX, SPRING_CONFIG_FAST);
          positionY.value = withSpring(
            targetCenterY,
            SPRING_CONFIG_FAST,
            () => {
              'worklet';
              // Animation complete - hide floating tile
              draggingRackIndexShared.value = -1;
              animationStartedInWorklet.value = false;
              scheduleOnRN(onSettleComplete);
            }
          );
        }
      }

      // Board tile dropped on the rack: send it home to its own slot right
      // away on the UI thread, shrinking back to the rack look
      if (sourceType === 'board') {
        const rackLeft = rackLeftShared.value;
        const rackTop = rackTopShared.value;
        const rackBottom = rackBottomShared.value;
        const rackWidth = rackWidthShared.value;
        const visualSlot = rackPermutationShared.value.indexOf(
          draggingRackIndexShared.value
        );

        if (
          visualSlot !== -1 &&
          screenX >= rackLeft - TOUCH_TOLERANCE_PX &&
          screenX <= rackLeft + rackWidth + TOUCH_TOLERANCE_PX &&
          screenY >= rackTop - TOUCH_TOLERANCE_PX &&
          screenY <= rackBottom + TOUCH_TOLERANCE_PX
        ) {
          const tileSize = Math.min(rackWidth, rackBottom - rackTop);
          const slotWidth = (rackWidth - tileSize) / (SLOT_COUNT - 1);
          const targetCenterX =
            rackLeft +
            visualSlot * slotWidth +
            tileSize / 2 -
            containerOffsetX.value;
          const targetCenterY = rackTop + tileSize / 2 - containerOffsetY.value;

          animationStartedInWorklet.value = true;
          const timing = { duration: SETTLE_DURATION, easing: SETTLE_EASING };
          scale.value = withTiming(tileSize / TILE_SIZE, timing);
          liftProgress.value = withTiming(0, timing);
          positionX.value = withTiming(targetCenterX, timing);
          positionY.value = withTiming(targetCenterY, timing, (finished) => {
            'worklet';
            if (finished) {
              animationStartedInWorklet.value = false;
              scheduleOnRN(onSettleComplete);
            }
          });
        }
      }

      // Let JS handle state updates and callbacks
      scheduleOnRN(onGestureEndWithPosition, screenX, screenY);
    })
    .onFinalize((event) => {
      'worklet';
      // Reset activation flag for next gesture
      activatedImmediately.value = false;

      // Handle cancelled gestures (only if onEnd didn't already handle it)
      if (isDraggingShared.value) {
        isDraggingShared.value = false;
        grabOffsetX.value = 0;
        grabOffsetY.value = 0;
        draggingRackIndexShared.value = -1;
        draggingBoardPositionShared.value = null;
        lastDragEndTimeShared.value = Date.now();
        // Use absoluteX/absoluteY for reliable screen coordinates on real devices
        const screenX = event.absoluteX;
        const screenY = event.absoluteY;
        scheduleOnRN(onGestureEndWithPosition, screenX, screenY);
      }
    });

  // -------------------------------------------------------------------------
  // Context Value
  // -------------------------------------------------------------------------
  const contextValue = useMemo<DragDropContextType>(
    () => ({
      isDragging,
      isSettling,
      dragSource,
      dragTile,
      settlingTarget,
      recallingRackIndices,
      recallingRackIndicesShared,
      recallingBoardPositions,
      recallingBoardPositionsShared,
      boardLayout,
      getLastRackDrop,
      clearLastRackDrop,
      setBoardLayout,
      setRackLayout,
      updateRackTiles,
      registerDraggable,
      unregisterDraggable,
      startDragFromRack,
      startDragFromBoard,
      updateDrag,
      endDrag,
      startRecallAnimation,
      getBoardCell,
      draggingRackIndexShared,
      draggingBoardPositionShared,
      settlingTargetShared,
      rackPermutationShared,
      insertRackTileWorklet,
      shuffleRackWorklet,
      setRackPermutation,
    }),
    // NOTE: recallingRackIndices and recallingBoardPositions intentionally excluded
    // from dependency array to prevent mass re-renders of all consumers during recall.
    // The SharedValue versions (recallingRackIndicesShared, recallingBoardPositionsShared)
    // are used for frame-perfect hiding on the UI thread instead.
    [
      isDragging,
      isSettling,
      dragSource,
      dragTile,
      settlingTarget,
      recallingBoardPositions,
      recallingRackIndices,
      recallingRackIndicesShared,
      recallingBoardPositionsShared,
      boardLayout,
      getLastRackDrop,
      clearLastRackDrop,
      setBoardLayout,
      setRackLayout,
      updateRackTiles,
      registerDraggable,
      unregisterDraggable,
      startDragFromRack,
      startDragFromBoard,
      updateDrag,
      endDrag,
      startRecallAnimation,
      getBoardCell,
      draggingRackIndexShared,
      draggingBoardPositionShared,
      settlingTargetShared,
      rackPermutationShared,
      insertRackTileWorklet,
      shuffleRackWorklet,
      setRackPermutation,
    ]
  );

  // -------------------------------------------------------------------------
  // Render
  // -------------------------------------------------------------------------

  // Debug overlay for TestFlight diagnosis
  const handleCopyDebug = useCallback(() => {
    const text = JSON.stringify(debugInfo, null, 2);
    Clipboard.setString(text);
  }, [debugInfo]);

  const handleClearDebug = useCallback(() => {
    setDebugInfo([]);
  }, []);

  const debugOverlay = SHOW_DEBUG_OVERLAY && debugInfo.length > 0 && (
    <View style={styles.debugOverlay}>
      <View style={styles.debugHeader}>
        <Text style={styles.debugTitle}>Drop Debug ({debugInfo.length})</Text>
        <View style={styles.debugButtons}>
          <Pressable
            onPress={handleCopyDebug}
            style={({ pressed }) => [
              styles.debugButton,
              { opacity: pressed ? 0.7 : 1 },
            ]}
          >
            <Text style={styles.debugButtonText}>Copy</Text>
          </Pressable>
          <Pressable
            onPress={handleClearDebug}
            style={({ pressed }) => [
              styles.debugButton,
              { opacity: pressed ? 0.7 : 1 },
            ]}
          >
            <Text style={styles.debugButtonText}>Clear</Text>
          </Pressable>
        </View>
      </View>
      <ScrollView style={styles.debugScroll}>
        {debugInfo.map((info, idx) => (
          <View key={idx} style={styles.debugEntry}>
            <Text
              style={[
                styles.debugText,
                {
                  color:
                    info.placementResult === 'success'
                      ? '#4ecdc4'
                      : info.placementResult === 'failed'
                        ? '#ff6b6b'
                        : '#ffff00',
                },
              ]}
            >
              [{info.timestamp}] cell=
              {info.cellResult
                ? `${info.cellResult.x},${info.cellResult.y}`
                : 'NULL'}{' '}
              → {info.placementResult || 'pending'}
            </Text>
            {info.failReason && (
              <Text style={[styles.debugText, { color: '#ff6b6b' }]}>
                reason: {info.failReason}
              </Text>
            )}
            <Text style={styles.debugText}>
              drop: x={info.dropPosition?.x.toFixed(1)} y=
              {info.dropPosition?.y.toFixed(1)}
            </Text>
            <Text style={styles.debugText}>
              board: x={info.boardLayout?.x.toFixed(1)} y=
              {info.boardLayout?.y.toFixed(1)} w=
              {info.boardLayout?.width.toFixed(1)} cell=
              {info.boardLayout?.cellSize.toFixed(2)}
            </Text>
            <Text style={styles.debugText}>
              shared: L={info.sharedValues?.boardLeft.toFixed(1)} T=
              {info.sharedValues?.boardTop.toFixed(1)} cs=
              {info.sharedValues?.cellSize.toFixed(2)}
            </Text>
            <Text style={styles.debugText}>
              offset: x={info.containerOffset?.x.toFixed(1)} y=
              {info.containerOffset?.y.toFixed(1)}
            </Text>
            {info.boardLayout && info.dropPosition && (
              <Text style={styles.debugText}>
                relPos: x=
                {(info.dropPosition.x - info.boardLayout.x).toFixed(1)} y=
                {(info.dropPosition.y - info.boardLayout.y).toFixed(
                  1
                )} (max: {info.boardLayout.width.toFixed(1)})
              </Text>
            )}
          </View>
        ))}
      </ScrollView>
    </View>
  );

  // Per-tile floating approach: render one floating tile per rack slot.
  // Each knows its content at render time - no sync between worklet and React needed!
  // Visibility is controlled by worklet checking if this rackIndex is being dragged.
  const floatingTiles = (
    <View style={styles.floatingContainer} pointerEvents="none">
      {/* Rack floating tiles - one per slot, visibility controlled by worklet */}
      {rackTiles.map((tile, rackIndex) => (
        <RackFloatingTile
          key={rackIndex}
          tile={tile}
          rackIndex={rackIndex}
          positionX={positionX}
          positionY={positionY}
          grabOffsetX={grabOffsetX}
          grabOffsetY={grabOffsetY}
          scale={scale}
          liftProgress={liftProgress}
          draggingRackIndex={draggingRackIndexShared}
        />
      ))}
      {/* Board floating tile - for pending tiles dragged from board */}
      <BoardFloatingTile
        tile={boardFloatingTile}
        positionX={positionX}
        positionY={positionY}
        grabOffsetX={grabOffsetX}
        grabOffsetY={grabOffsetY}
        scale={scale}
        liftProgress={liftProgress}
        opacity={boardFloatingOpacity}
        shouldShow={boardFloatingShouldShow}
        draggingBoardPosition={draggingBoardPositionShared}
        pendingBoardPosition={pendingBoardPosition}
        boardTilesShared={boardTilesShared}
      />
      <RecallingTiles tiles={recallingTiles} progress={recallProgress} />
    </View>
  );

  const boardCellDragApi = useMemo<BoardCellDragApi>(
    () => ({
      startDragFromBoard,
      updateDrag,
      endDrag,
      registerDraggable,
      unregisterDraggable,
      recallingBoardPositionsShared,
      draggingBoardPositionShared,
      settlingTargetShared,
    }),
    [
      startDragFromBoard,
      updateDrag,
      endDrag,
      registerDraggable,
      unregisterDraggable,
      recallingBoardPositionsShared,
      draggingBoardPositionShared,
      settlingTargetShared,
    ]
  );

  return (
    <BoardCellDragContext.Provider value={boardCellDragApi}>
      <DragDropContext.Provider value={contextValue}>
        {Platform.OS === 'web' ? (
          <>
            {children}
            {floatingTiles}
          </>
        ) : (
          <View
            ref={containerRef}
            style={styles.container}
            onLayout={handleContainerLayout}
          >
            <GestureDetector gesture={panGesture}>
              <Animated.View style={styles.container}>{children}</Animated.View>
            </GestureDetector>
            {floatingTiles}
            {debugOverlay}
          </View>
        )}
      </DragDropContext.Provider>
    </BoardCellDragContext.Provider>
  );
}

// ============================================================================
// Styles
// ============================================================================

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  floatingContainer: {
    ...StyleSheet.absoluteFill,
    zIndex: 1000,
    pointerEvents: 'none',
  },
  floatingTile: {
    position: 'absolute',
    top: 0,
    left: 0,
    width: TILE_SIZE,
    height: TILE_SIZE,
    zIndex: 1000,
  },
  floatingTileBase: {
    position: 'absolute',
    top: 0,
    left: 0,
    zIndex: 1000,
    // Width/height controlled via animatedStyle for pixel-perfect sizing
  },
  // Simple tile for recall animation (lightweight, no hooks)
  // Background and border colors are animated - see RecallingTileItem
  simpleTile: {
    width: '100%',
    height: '100%',
    borderRadius: 5,
    justifyContent: 'center',
    alignItems: 'center',
    borderTopWidth: 2,
    borderLeftWidth: 2,
    borderBottomWidth: 2,
    borderRightWidth: 2,
    shadowColor: '#000',
    shadowOffset: { width: 1, height: 2 },
    shadowOpacity: 0.3,
    shadowRadius: 3,
    elevation: 4,
  },
  simpleTileLetter: {
    fontSize: Math.round(TILE_SIZE * 0.65), // Match unified tile (34px)
    fontWeight: '700',
    color: '#333333',
    textAlign: 'center',
    marginRight: '15%',
  },
  simpleTilePoints: {
    position: 'absolute',
    bottom: '-4%',
    right: 0,
    fontSize: Math.round(TILE_SIZE * 0.38), // Match unified tile (20px)
    fontWeight: '600',
    color: '#333333',
  },
  // Debug overlay styles
  debugOverlay: {
    position: 'absolute',
    top: 50,
    left: 10,
    right: 10,
    maxHeight: 300,
    backgroundColor: 'rgba(0, 0, 0, 0.9)',
    borderRadius: 8,
    padding: 8,
    zIndex: 2000,
  },
  debugHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#444',
    paddingBottom: 4,
  },
  debugTitle: {
    color: '#ff6b6b',
    fontSize: 14,
    fontWeight: 'bold',
  },
  debugButtons: {
    flexDirection: 'row',
    gap: 8,
  },
  debugButton: {
    backgroundColor: '#333',
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 4,
  },
  debugButtonText: {
    color: '#4ecdc4',
    fontSize: 12,
    fontWeight: '600',
  },
  debugScroll: {
    maxHeight: 220,
  },
  debugEntry: {
    marginBottom: 8,
    paddingBottom: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#333',
  },
  debugText: {
    color: '#fff',
    fontSize: 10,
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
    lineHeight: 14,
  },
});

// ============================================================================
// Hook
// ============================================================================

export function useDragDrop() {
  const context = useContext(DragDropContext);
  if (!context) {
    throw new Error('useDragDrop must be used within a DragDropProvider');
  }
  return context;
}

// Stable drag API for board cells; its identity never changes
export function useBoardCellDrag() {
  const context = useContext(BoardCellDragContext);
  if (!context) {
    throw new Error('useBoardCellDrag must be used within a DragDropProvider');
  }
  return context;
}

// Drag state for a single board cell. Each value is a primitive, so a cell
// only re-renders when its own state changes.
export function useBoardCellDragState(x: number, y: number) {
  const isAtCell = (target: { type: string; x?: number; y?: number } | null) =>
    target?.type === 'board' && target.x === x && target.y === y;

  const isThisDragging = useBoardDragStore(
    (s) => s.dragStatus === 'dragging' && isAtCell(s.dragSource)
  );
  const isSettlingToThis = useBoardDragStore(
    (s) => s.dragStatus === 'settling' && isAtCell(s.settlingTarget)
  );
  const isSettlingFromThis = useBoardDragStore(
    (s) => s.dragStatus === 'settling' && isAtCell(s.dragSource)
  );
  const isBeingRecalled = useBoardDragStore((s) =>
    s.recallingBoardPositions.some((pos) => pos.x === x && pos.y === y)
  );
  const boardLayout = useBoardDragStore((s) => s.boardLayout);

  return {
    isThisDragging,
    isSettlingToThis,
    isSettlingFromThis,
    isBeingRecalled,
    boardLayout,
  };
}

// ============================================================================
// Exports
// ============================================================================

export type { DragSource, DropTarget, BoardLayout, RackLayout };
