// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {HuntRules} from "./board/HuntRules.sol";

/// @title GlassArena — the same hunt on a transparent chain (the baseline, not the game).
/// @notice Identical rules and moves, with the target's cell and the draws in plaintext storage, as any
/// transparent implementation must keep them. Anyone reading state wins; that is the point of comparing.
contract GlassArena {
    struct Hunt {
        address player;
        uint8 level;
        uint8 hunter;
        uint8 target;
        uint8 turn;
        uint8 netsUsed;
        bool over;
        bool captured;
    }

    uint64 public immutable walk;
    uint8 public immutable hunterStart;
    uint64 public immutable spawns;

    uint256 public huntCount;
    mapping(uint256 huntId => Hunt) public hunts;

    event TurnPlayed(uint256 indexed huntId, uint8 turn, uint8 hunter, uint8 action, uint8 result);
    event HuntEnded(uint256 indexed huntId, bool captured, uint8 turns);

    error UnknownLevel(uint8 level);
    error NotPlayer();
    error Over();
    error OutOfReach(uint8 from, uint8 dest);
    error UnknownAction(uint8 action);
    error NoNetsLeft();

    constructor(uint64 walk_, uint8 hunterStart_, uint64 spawns_) {
        HuntRules.validate(HuntRules.District(walk_, hunterStart_, spawns_));
        walk = walk_;
        hunterStart = hunterStart_;
        spawns = spawns_;
    }

    function startHunt(uint8 level) external returns (uint256 huntId) {
        if (level >= HuntRules.LEVEL_COUNT) revert UnknownLevel(level);
        huntId = ++huntCount;
        uint8 spawnIndex = uint8(_draw(huntId, 0) % HuntRules.SPAWN_COUNT);
        hunts[huntId] = Hunt(msg.sender, level, hunterStart, uint8(spawns >> (8 * spawnIndex)), 0, 0, false, false);
    }

    function play(uint256 huntId, uint8 dest, uint8 action) external {
        Hunt storage hunt = hunts[huntId];
        if (hunt.player != msg.sender) revert NotPlayer();
        if (hunt.over) revert Over();
        HuntRules.District memory d = HuntRules.District(walk, hunterStart, spawns);
        if (!HuntRules.isLegalDestination(d, hunt.hunter, dest)) revert OutOfReach(hunt.hunter, dest);
        if (action > HuntRules.ACTION_CATCH) revert UnknownAction(action);
        if (action == HuntRules.ACTION_CATCH) {
            if (hunt.netsUsed == HuntRules.NETS) revert NoNetsLeft();
            hunt.netsUsed += 1;
        }

        uint8 draw = uint8(_draw(huntId, hunt.turn + 1) % HuntRules.DRAW_BOUND);
        bool hit = HuntRules.hits(action, hunt.target, dest);
        uint8 result = action == HuntRules.ACTION_SCAN ? HuntRules.scanBand(hunt.target, dest) : (hit ? 1 : 0);
        if (!hit && HuntRules.runs(hunt.level, hunt.target, dest)) {
            hunt.target = HuntRules.moveTarget(walk, hunt.target, dest, draw);
        }

        hunt.hunter = dest;
        hunt.turn += 1;
        emit TurnPlayed(huntId, hunt.turn, dest, action, result);
        if (hit || hunt.turn == HuntRules.MAX_TURNS) {
            hunt.over = true;
            hunt.captured = hit;
            emit HuntEnded(huntId, hit, hunt.turn);
        }
    }

    function _draw(uint256 huntId, uint256 turn) private view returns (uint256) {
        return uint256(keccak256(abi.encode(block.prevrandao, huntId, turn)));
    }
}
