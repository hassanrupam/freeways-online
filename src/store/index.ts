import { configureStore, combineReducers } from '@reduxjs/toolkit';
import { persistStore, persistReducer } from 'redux-persist';
import storage from 'redux-persist/lib/storage'; // LocalStorage adapter

/* @ts-ignore */
import { encryptTransform } from 'redux-persist-transform-encrypt';
import { TypedUseSelectorHook, useDispatch, useSelector } from 'react-redux';

// Import slice reducers
import globalSlice from './slices/globalSlice';
import gameLevelSlice from './slices/gameLevelSlice';
import levelWiseRoadSlice from './slices/levelWiseRoadSlice';
import progressSlice from './slices/progressSlice';
import syncSlice from './slices/syncSlice';
import settingsSlice from './slices/settingsSlice';
import triesSlice from './slices/triesSlice';

// Determine whether encryption is enabled based on the environment variable
const encryptionEnabled = process.env.NEXT_PUBLIC_REDUX_PERSIST_ENCRYPTION === 'true';

// Even versions are plain, odd ones encrypted. Versions 0 and 1 kept the roads of a single level only.
const SCHEMA_VERSION = 2;
const persistVersion = SCHEMA_VERSION + (encryptionEnabled ? 1 : 0);

const migratePersistedState = (state: any) => {
  const previousVersion = state?._persist?.version ?? 0;
  if (!state || previousVersion % 2 !== persistVersion % 2) {
    // Nothing stored, or stored with the other encryption mode – start fresh
    return undefined;
  }
  if (previousVersion >= SCHEMA_VERSION) return state;

  const saved = state.levelWiseRoad?.levelWiseRoad;
  const level = Number(String(saved?.levelStoreKey ?? '').replace('canvas-', ''));
  return {
    _persist: state._persist,
    levelWiseRoad: {
      roadsByLevel: level && saved.roadCoordinates?.length ? { [level]: saved.roadCoordinates } : {},
    },
  };
};

// Configure persist settings, including versioning and a migration function
const persistConfig = {
  key: 'root',
  storage: storage,
  whitelist: ['gameLevel','levelWiseRoad','progress','sync','tries','settings'], // reducers to persist (others will not be persisted)
  version: persistVersion,
  migrate: (state: any) => Promise.resolve(migratePersistedState(state)),
  transforms: [] as any[],
};

// Conditionally add the encryption transform if encryption is enabled
if (encryptionEnabled) {
  const encoder = encryptTransform({
    secretKey: process.env.NEXT_PUBLIC_REDUX_PERSIST_ENCRYPTION_SECRET_KEY || 'my-super-secret-key',
    onError: (error: Error) => {
      console.error('Encryption error:', error);
    },
  });
  persistConfig.transforms.push(encoder);
}

// Combine reducers into a root reducer
const rootReducer = combineReducers({
  global: globalSlice,
  gameLevel: gameLevelSlice,
  levelWiseRoad: levelWiseRoadSlice,
  progress: progressSlice,
  sync: syncSlice,
  tries: triesSlice,
  settings: settingsSlice,
});

// Wrap the root reducer with persistReducer using the above config
const persistedReducer = persistReducer(persistConfig, rootReducer);

// Create the Redux store with the persisted reducer
export const store = configureStore({
  reducer: persistedReducer,
  middleware: (getDefaultMiddleware) =>
    getDefaultMiddleware({
      serializableCheck: false, // Disable serialization check for redux-persist
    }),
});


// Create the persistor from the store
export const persistor = persistStore(store);

// Define types and hooks for later use in your app
export type RootState = ReturnType<typeof store.getState>;
export type AppDispatch = typeof store.dispatch;
export const useAppDispatch = () => useDispatch<AppDispatch>();
export const useAppSelector: TypedUseSelectorHook<RootState> = useSelector;

