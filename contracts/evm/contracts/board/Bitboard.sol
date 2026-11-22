// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

/// @notice 8×8 board as 64-bit masks: cell i = row * 8 + col, bit i set ⇔ cell i in the set.
/// Bit-identical to packages/rules/src/board.ts; the encrypted target is a one-hot euint64 in this layout.
library Bitboard {
    uint64 internal constant COL0 = 0x0101010101010101;
    uint64 internal constant COL7 = 0x8080808080808080;

    uint8 internal constant NORTH = 0;
    uint8 internal constant EAST = 1;
    uint8 internal constant SOUTH = 2;
    uint8 internal constant WEST = 3;

    function bit(uint8 cell) internal pure returns (uint64) {
        return uint64(1) << cell;
    }

    function has(uint64 mask, uint8 cell) internal pure returns (bool) {
        return cell < 64 && (mask >> cell) & 1 == 1;
    }

    function shift(uint64 mask, uint8 dir) internal pure returns (uint64) {
        if (dir == NORTH) return mask >> 8;
        if (dir == SOUTH) return mask << 8;
        if (dir == EAST) return (mask << 1) & ~COL0;
        return (mask >> 1) & ~COL7;
    }

    /// @dev Applied after a shift in `dir`: keeps streets and drops bits that wrapped across an edge.
    function dirMask(uint8 dir, uint64 walk) internal pure returns (uint64) {
        if (dir == EAST) return walk & ~COL0;
        if (dir == WEST) return walk & ~COL7;
        return walk;
    }

    /// @notice Cells within Manhattan distance `radius` of `center` (walls included).
    function ring(uint8 center, uint8 radius) internal pure returns (uint64 mask) {
        uint256 r0 = center >> 3;
        uint256 c0 = center & 7;
        for (uint8 cell = 0; cell < 64; cell++) {
            uint256 r = cell >> 3;
            uint256 c = cell & 7;
            uint256 dist = (r > r0 ? r - r0 : r0 - r) + (c > c0 ? c - c0 : c0 - c);
            if (dist <= radius) mask |= bit(cell);
        }
    }

    /// @notice Cells reachable from `from` in at most `steps` orthogonal moves through `walk`.
    function reach(uint8 from, uint8 steps, uint64 walk) internal pure returns (uint64 frontier) {
        frontier = bit(from);
        for (uint8 i = 0; i < steps; i++) {
            uint64 next = frontier;
            for (uint8 dir = 0; dir < 4; dir++) next |= shift(frontier, dir) & dirMask(dir, walk);
            frontier = next;
        }
    }

    function indexOf(uint64 oneHot) internal pure returns (uint8 cell) {
        require(oneHot != 0 && oneHot & (oneHot - 1) == 0, "Bitboard: not one-hot");
        while (oneHot > 1) {
            oneHot >>= 1;
            cell++;
        }
    }
}
