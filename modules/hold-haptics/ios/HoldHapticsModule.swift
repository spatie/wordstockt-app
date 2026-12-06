import CoreHaptics
import ExpoModulesCore
import UIKit

public class HoldHapticsModule: Module {
  private var engine: CHHapticEngine?
  private var player: CHHapticPatternPlayer?
  private var completionPlayer: CHHapticPatternPlayer?
  private var completionTime: TimeInterval = 0
  private var completionIntensity: Float = 1

  public func definition() -> ModuleDefinition {
    Name("HoldHaptics")

    AsyncFunction("start") { (settings: [String: Double]) -> Bool in
      self.start(settings)
    }.runOnQueue(.main)

    AsyncFunction("complete") {
      // Only a still-held charge may request completion. Cancellation removes
      // both players, including a completion queued just before touch release.
      guard self.player != nil, self.completionPlayer == nil,
            let engine = self.engine,
            UIApplication.shared.applicationState == .active else { return }
      do {
        let pattern = try CHHapticPattern(events: [
          self.transient(0, self.completionIntensity, 1)
        ], parameters: [])
        self.completionPlayer = try engine.makePlayer(with: pattern)
        let time = self.completionTime > engine.currentTime ? self.completionTime : CHHapticTimeImmediate
        try self.completionPlayer?.start(atTime: time)
      } catch {
        self.stop()
      }
    }.runOnQueue(.main)

    AsyncFunction("stop") {
      self.stop()
    }.runOnQueue(.main)

    // Native cancellation still works when JS is suspended in the background.
    OnAppEntersBackground { self.stop() }
    OnDestroy {
      self.stop()
      self.engine?.stop(completionHandler: nil)
    }
  }

  private func bounded(_ value: Double?, _ fallback: Double, _ minValue: Double, _ maxValue: Double) -> Double {
    guard let value = value, value.isFinite else { return fallback }
    return min(maxValue, max(minValue, value))
  }

  private func start(_ settings: [String: Double]) -> Bool {
    stop()
    guard CHHapticEngine.capabilitiesForHardware().supportsHaptics,
          !ProcessInfo.processInfo.isLowPowerModeEnabled,
          UIApplication.shared.applicationState == .active else { return false }
    do {
      if engine == nil {
        let engine = try CHHapticEngine()
        engine.playsHapticsOnly = true
        engine.isAutoShutdownEnabled = true
        self.engine = engine
      }
      guard let engine = engine else { return false }
      try engine.start()
      let duration = bounded(settings["durationMs"], 2000, 500, 2000) / 1000
      let pattern = try playPattern(settings, duration)
      player = try engine.makePlayer(with: pattern)
      try player?.start(atTime: CHHapticTimeImmediate)
      completionTime = engine.currentTime + duration
      completionIntensity = Float(bounded(settings["snap"], 1, 0, 1))
      return true
    } catch {
      stop()
      return false
    }
  }

  private func playPattern(_ settings: [String: Double], _ duration: Double) throws -> CHHapticPattern {
    let rampStart = (duration * 1000 * bounded(settings["rampStart"], 0.65, 0.2, 0.9)).rounded() / 1000
    let firstGap = bounded(settings["firstIntervalMs"], 200, 50, 300) / 1000
    let lastGap = min(firstGap, bounded(settings["lastIntervalMs"], 20, 20, 150) / 1000)
    let pulseFrom = bounded(settings["pulseStart"], 0.45, 0, 1)
    let pulseTo = bounded(settings["pulseEnd"], 1, 0, 1)
    let sharpnessFrom = bounded(settings["sharpnessFrom"], 0.25, 0, 1)
    let sharpnessTo = bounded(settings["sharpnessTo"], 1, 0, 1)
    var events: [CHHapticEvent] = []
    var times: [Double] = []
    var time = 0.0
    while time < rampStart {
      let fraction = time / rampStart
      times.append(time)
      time += firstGap + fraction * (lastGap - firstGap)
    }
    for (index, time) in times.enumerated() {
      let fraction = Double(index) / Double(max(1, times.count - 1))
      events.append(transient(time, Float(pulseFrom + fraction * (pulseTo - pulseFrom)),
                              Float(sharpnessFrom + fraction * (sharpnessTo - sharpnessFrom))))
    }
    events.append(CHHapticEvent(eventType: .hapticContinuous, parameters: [
      CHHapticEventParameter(parameterID: .hapticIntensity, value: 1),
      CHHapticEventParameter(parameterID: .hapticSharpness, value: 0)
    ], relativeTime: rampStart, duration: duration - rampStart))
    let curves = [
      CHHapticParameterCurve(parameterID: .hapticIntensityControl, controlPoints: [
        .init(relativeTime: 0, value: Float(bounded(settings["rampFrom"], 0.5, 0, 1))),
        .init(relativeTime: duration - rampStart, value: Float(bounded(settings["rampTo"], 1, 0, 1)))
      ], relativeTime: rampStart),
      CHHapticParameterCurve(parameterID: .hapticSharpnessControl, controlPoints: [
        .init(relativeTime: 0, value: Float(sharpnessFrom)),
        .init(relativeTime: duration - rampStart, value: Float(sharpnessTo))
      ], relativeTime: rampStart)
    ]
    return try CHHapticPattern(events: events, parameterCurves: curves)
  }

  private func stop() {
    do {
      // Unlike stop(atTime:), cancel also removes future scheduled commands.
      try player?.cancel()
      try completionPlayer?.cancel()
    } catch {
      // If an interrupted player refuses cancellation, stop the whole engine.
      engine?.stop(completionHandler: nil)
      engine = nil
    }
    player = nil
    completionPlayer = nil
  }

  private func transient(_ time: Double, _ intensity: Float, _ sharpness: Float) -> CHHapticEvent {
    CHHapticEvent(eventType: .hapticTransient, parameters: [
      CHHapticEventParameter(parameterID: .hapticIntensity, value: intensity),
      CHHapticEventParameter(parameterID: .hapticSharpness, value: sharpness)
    ], relativeTime: time)
  }
}
