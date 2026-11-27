module.exports = function (api) {
  api.cache(true);
  return {
    presets: [['babel-preset-expo', { jsxImportSource: 'react' }]],
    plugins: [
      // Reanimated's plugin has to stay last in the list.
      'react-native-worklets/plugin',
    ],
  };
};
