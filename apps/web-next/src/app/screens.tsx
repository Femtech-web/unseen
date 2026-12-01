'use client';

import dynamic from 'next/dynamic';

// Both screens live on browser storage, a guest key and the relayer's WASM: there is nothing to render on a server.
export const GameScreen = dynamic(() => import('../App').then((m) => m.App), { ssr: false });
export const GetawayScreen = dynamic(() => import('../getaway/Getaway').then((m) => m.Getaway), { ssr: false });
