# ADR 001: contracts on @fhevm/solidity 0.11.1 with @fhevm/hardhat-plugin 0.4.2

**Status:** accepted 2026-11-22 (owner choice).

**Context.** `@fhevm/solidity` 0.13.4 is the newest library. The stable Hardhat plugin 0.4.2 refuses it at compile time ("Unexpected ZamaConfig.sol file … not supported"). Supporting it requires the alpha plugin 0.13.0-1 (2026-09-25), which depends on `@fhevm/sdk`. Zama's setup docs point to the FHEVM Hardhat template, whose `main` branch pins 0.11.x with plugin 0.4.2. Both library versions carry identical Sepolia addresses (ACL `0xf0Ffdc93…433D`, executor `0x92C92083…c127`, KMS verifier `0xbE0E3839…311A`).

**Decision.** Contracts use 0.11.1 with plugin 0.4.2. The client uses Zama's documented default SDK (`@zama-fhe/sdk`); the Sepolia relayer needs no API key.

**Consequences.** We use stable, documented tooling that the owner's earlier Sepolia projects already proved. The mock prices HCU with host-contracts 0.10.0, while Sepolia runs `HCULimit` v0.5.0, so F2 is reconfirmed on Sepolia. Revisit once the template moves to 0.13.
