import { createSlice, type PayloadAction } from '@reduxjs/toolkit';
import { Learn2018Helper } from 'thu-learn-lib';

import { getStoredCredential } from '../../utils/auth';
import { getFinger } from '../../utils/finger';

export const createHelper = () =>
  new Learn2018Helper({
    provider: async () => {
      const [credential, finger] = await Promise.all([getStoredCredential(), getFinger()]);
      return {
        username: credential?.username,
        password: credential?.password,
        ...finger,
      };
    },
  });

export interface HelperState {
  helper: Learn2018Helper;
  loggedIn: boolean;
}

const initialState: HelperState = {
  helper: createHelper(),
  loggedIn: false,
};

export const helperSlice = createSlice({
  name: 'helper',
  initialState,
  reducers: {
    loggedIn: (state) => {
      state.loggedIn = true;
    },
    loggedOut: (state) => {
      state.helper = createHelper();
      state.loggedIn = false;
    },
    updateHelper: (state, action: PayloadAction<Learn2018Helper>) => {
      state.helper = action.payload;
    },
  },
});

export default helperSlice.reducer;
