# agent44 React Native example

An Expo app that uses `@agent44/react-native` from this repository (`file:..`). agent44 is at [agent44.ai](https://agent44.ai).

```sh
cp .env.example .env   # add your public SDK keys
npm install
npx expo start
```

Push needs a development build (`npx expo run:ios` / `run:android`), not Expo Go. For `run:ios`, use a UTF-8 shell (`export LANG=en_US.UTF-8`) or CocoaPods fails.

Without keys the home screen says so in red and the agent44 buttons do nothing.
