// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {Bitboard} from "../board/Bitboard.sol";
import {HuntRules} from "../board/HuntRules.sol";

/// @dev Exposes the plaintext rules so tests can diff them against packages/rules.
contract RulesHarness {
    function ring(uint8 center, uint8 radius) external pure returns (uint64) {
        return Bitboard.ring(center, radius);
    }

    function reach(uint8 from, uint8 steps, uint64 walk) external pure returns (uint64) {
        return Bitboard.reach(from, steps, walk);
    }

    function scanBand(uint8 target, uint8 hunter) external pure returns (uint8) {
        return HuntRules.scanBand(target, hunter);
    }

    function moveTarget(uint64 walk, uint8 target, uint8 hunter, uint8 draw) external pure returns (uint8) {
        return HuntRules.moveTarget(walk, target, hunter, draw);
    }

    /// @dev Batched to keep the parity sweep fast: one call per (target, hunter) pair, all four draws.
    function moveTargetAllDraws(uint64 walk, uint8 target, uint8 hunter) external pure returns (uint8[4] memory out) {
        for (uint8 draw = 0; draw < 4; draw++) out[draw] = HuntRules.moveTarget(walk, target, hunter, draw);
    }

    /// @dev Batched like moveTargetAllDraws: whether each level runs, and whether a scan or a net hits.
    function outcomes(
        uint8 target,
        uint8 hunter
    ) external pure returns (bool[3] memory runsByLevel, bool scanHits, bool netHits) {
        for (uint8 level = 0; level < HuntRules.LEVEL_COUNT; level++) runsByLevel[level] = HuntRules.runs(level, target, hunter);
        scanHits = HuntRules.hits(HuntRules.ACTION_SCAN, target, hunter);
        netHits = HuntRules.hits(HuntRules.ACTION_CATCH, target, hunter);
    }
}
