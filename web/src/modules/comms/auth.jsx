// Adattatore di autenticazione: l'utente arriva dalla Suite (GET /api/comms/state). Profili: ADMIN, EDITOR, VIEWER.
import React, { createContext, useContext } from 'react';

const AuthCtx = createContext({ user: null, state: null });
export function AuthProvider({ user, state, children }) { return <AuthCtx.Provider value={{ user, state }}>{children}</AuthCtx.Provider>; }
export const useAuth = () => useContext(AuthCtx);
