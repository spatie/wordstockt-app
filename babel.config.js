module.exports = function (api) {
  api.cache(true);
  return {
    presets: ['babel-preset-expo'],
    plugins: ['@flareapp/react-native-sourcemaps/babel'],
  };
};
