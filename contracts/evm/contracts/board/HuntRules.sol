// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {Bitboard} from "./Bitboard.sol";

/// @notice The game's rules in plaintext. HuntArena computes the same rules over ciphertexts; this library
/// re-executes them over a decrypted transcript (audit) and runs the transparent baseline (GlassArena).
/// Must stay identical to packages/rules/src/rules.ts.
library HuntRules {
    uint8 internal constant MAX_TURNS = 8;
    uint8 internal constant MOVE_RANGE = 2;
    uint8 internal constant HOT_RADIUS = 1;
    uint8 internal constant WARM_RADIUS = 3;
    uint8 internal constant COOL_RADIUS = 5;
    uint8 internal constant NET_RADIUS = 1;
    uint8 internal constant DANGER_RADIUS = 1;
    /// @dev A wary target runs only when the hunter ends a turn this close: exactly the WARM and HOT clues.
    uint8 internal constant HEAR_RADIUS = 3;
    uint8 internal constant NETS = 3;
    uint8 internal constant DRAW_BOUND = 4;
    uint8 internal constant SPAWN_COUNT = 8;

    uint8 internal constant ACTION_SCAN = 0;
    uint8 internal constant ACTION_CATCH = 1;

    /// @dev The Package never moves, the Lookout runs when it hears the hunter, the Courier runs every turn.
    uint8 internal constant LEVEL_PACKAGE = 0;
    uint8 internal constant LEVEL_LOOKOUT = 1;
    uint8 internal constant LEVEL_COURIER = 2;
    uint8 internal constant LEVEL_COUNT = 3;

    struct District {
        uint64 walk;
        uint8 hunterStart;
        /// @dev Eight spawn cells, byte k = spawn k.
        uint64 spawns;
    }

    function spawnCell(District memory d, uint8 index) internal pure returns (uint8) {
        return uint8(d.spawns >> (8 * index));
    }

    function isLegalDestination(District memory d, uint8 from, uint8 dest) internal pure returns (bool) {
        return Bitboard.has(Bitboard.reach(from, MOVE_RANGE, d.walk), dest);
    }

    /// @notice How many scan rings contain the target: 0 cold (≥ 6), 1 cool (4–5), 2 warm (2–3), 3 hot (≤ 1).
    function scanBand(uint8 target, uint8 hunter) internal pure returns (uint8 band) {
        if (Bitboard.has(Bitboard.ring(hunter, HOT_RADIUS), target)) band++;
        if (Bitboard.has(Bitboard.ring(hunter, WARM_RADIUS), target)) band++;
        if (Bitboard.has(Bitboard.ring(hunter, COOL_RADIUS), target)) band++;
    }

    function caught(uint8 target, uint8 hunter) internal pure returns (bool) {
        return Bitboard.has(Bitboard.ring(hunter, NET_RADIUS), target);
    }

    /// @notice A scan finds the target by standing on it; a net catches it anywhere under the net.
    function hits(uint8 action, uint8 target, uint8 hunter) internal pure returns (bool) {
        return action == ACTION_SCAN ? target == hunter : caught(target, hunter);
    }

    /// @notice Whether the target moves after the hunter acted from `hunter` and missed.
    function runs(uint8 level, uint8 target, uint8 hunter) internal pure returns (bool) {
        if (level == LEVEL_PACKAGE) return false;
        return level == LEVEL_COURIER || Bitboard.has(Bitboard.ring(hunter, HEAR_RADIUS), target);
    }

    /// @notice Try the drawn direction, then the others clockwise; take the first open street that is not
    /// next to (or on) the hunter; with none, hold still.
    function moveTarget(uint64 walk, uint8 target, uint8 hunter, uint8 draw) internal pure returns (uint8) {
        uint64 safe = ~Bitboard.ring(hunter, DANGER_RADIUS);
        uint64 position = Bitboard.bit(target);
        for (uint8 k = 0; k < 4; k++) {
            uint8 dir = (draw + k) % 4;
            uint64 candidate = Bitboard.shift(position, dir) & Bitboard.dirMask(dir, walk) & safe;
            if (candidate != 0) return Bitboard.indexOf(candidate);
        }
        return target;
    }

    function validate(District memory d) internal pure {
        require(Bitboard.has(d.walk, d.hunterStart), "HuntRules: hunter start is a wall");
        for (uint8 k = 0; k < SPAWN_COUNT; k++) {
            require(Bitboard.has(d.walk, spawnCell(d, k)), "HuntRules: spawn is a wall");
        }
    }
}
