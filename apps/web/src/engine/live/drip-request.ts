/** What a guest signs to ask the gas drip for a top-up: proof that the request comes from the key being funded. */
export const dripMessage = (address: string, at: number): string => `Unseen gas drip: top up ${address} at ${at}`;

/** Why the drip did not send. The page words each one; the server never sends prose. */
export type DripRefusal = 'off' | 'invalid' | 'fees' | 'budget' | 'busy' | 'failed';
