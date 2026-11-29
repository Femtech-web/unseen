// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {FHE, ebool, euint8, euint64} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaEthereumConfig} from "@fhevm/solidity/config/ZamaConfig.sol";
import {Bitboard} from "./board/Bitboard.sol";
import {HuntRules} from "./board/HuntRules.sol";

/// @title HuntArena — hunt a target whose cell exists only as a ciphertext.
/// @notice The target's position is a one-hot euint64. No account is ever granted access to it or to the
/// draws that move it: only this contract computes on them, and the threshold KMS decrypts them for the
/// public once the hunt is over. Every value that drove the hunt is then audited against HuntRules.
contract HuntArena is ZamaEthereumConfig {
    enum Status {
        None,
        Active,
        Captured,
        Escaped,
        Abandoned
    }

    enum Audit {
        None,
        Consistent,
        Inconsistent
    }

    struct Hunt {
        address player;
        uint8 level;
        uint8 hunter;
        uint8 turn;
        uint8 netsUsed;
        Status status;
        Audit audit;
        euint8 spawnIndex;
        euint64 start;
        euint64 target;
    }

    struct TurnLog {
        uint8 hunter;
        uint8 action;
        euint8 draw;
        /// @dev Scan band (0 cold, 1 cool, 2 warm, 3 hot), private to the player; or the net result (1 netted).
        euint8 result;
        /// @dev Found (the hunter stood on it) or netted. Publicly decryptable from the moment it is computed.
        ebool hit;
        euint64 targetAfter;
    }

    uint64 public immutable walk;
    uint8 public immutable hunterStart;
    uint64 public immutable spawns;

    uint256 public huntCount;
    mapping(uint256 huntId => Hunt) private _hunts;
    mapping(uint256 huntId => TurnLog[]) private _turns;

    event HuntStarted(uint256 indexed huntId, address indexed player, uint8 level);
    event TurnPlayed(uint256 indexed huntId, uint8 turn, uint8 hunter, uint8 action, bytes32 result, bytes32 hit);
    /// @notice The hunt is over and its whole hidden transcript is open to public decryption.
    event HuntEnded(uint256 indexed huntId, Status status, uint8 turns, bytes32[] transcript);
    event HuntAudited(uint256 indexed huntId, bool consistent, uint256 firstMismatch);

    error UnknownLevel(uint8 level);
    error NotPlayer();
    error WrongStatus(Status status);
    error NoTurnsLeft();
    error NotFinalTurn();
    error OutOfReach(uint8 from, uint8 dest);
    error UnknownAction(uint8 action);
    error NoNetsLeft();
    error AlreadyAudited();

    constructor(uint64 walk_, uint8 hunterStart_, uint64 spawns_) {
        HuntRules.validate(HuntRules.District(walk_, hunterStart_, spawns_));
        walk = walk_;
        hunterStart = hunterStart_;
        spawns = spawns_;
    }

    // ───────────────────────────── play ─────────────────────────────

    function startHunt(uint8 level) external returns (uint256 huntId) {
        if (level >= HuntRules.LEVEL_COUNT) revert UnknownLevel(level);
        huntId = ++huntCount;
        euint8 spawnIndex = FHE.randEuint8(HuntRules.SPAWN_COUNT);
        euint64 start = _spawnBoard(spawnIndex);

        FHE.allowThis(spawnIndex);
        FHE.allowThis(start);
        _hunts[huntId] = Hunt({
            player: msg.sender,
            level: level,
            hunter: hunterStart,
            turn: 0,
            netsUsed: 0,
            status: Status.Active,
            audit: Audit.None,
            spawnIndex: spawnIndex,
            start: start,
            target: start
        });
        emit HuntStarted(huntId, msg.sender, level);
    }

    /// @notice Move up to MOVE_RANGE streets, then scan (a private clue; standing on it finds it) or throw
    /// the net. From the second turn on, `previousMiss` is the KMS proof that the last turn missed: a hit
    /// ends the hunt through `finish` instead, so a turn's public outcome never costs its own transaction.
    function play(uint256 huntId, uint8 dest, uint8 action, bytes calldata previousMiss) external {
        Hunt storage hunt = _hunts[huntId];
        if (hunt.player != msg.sender) revert NotPlayer();
        if (hunt.status != Status.Active) revert WrongStatus(hunt.status);
        if (hunt.turn == HuntRules.MAX_TURNS) revert NoTurnsLeft();
        if (!HuntRules.isLegalDestination(_district(), hunt.hunter, dest)) revert OutOfReach(hunt.hunter, dest);
        if (action > HuntRules.ACTION_CATCH) revert UnknownAction(action);
        if (action == HuntRules.ACTION_CATCH) {
            if (hunt.netsUsed == HuntRules.NETS) revert NoNetsLeft();
            hunt.netsUsed += 1;
        }
        if (hunt.turn > 0) _checkLastHit(huntId, hunt.turn, false, previousMiss);

        euint64 target = hunt.target;
        euint8 draw = FHE.randEuint8(HuntRules.DRAW_BOUND);
        ebool hit;
        euint8 result;
        if (action == HuntRules.ACTION_SCAN) {
            hit = FHE.ne(FHE.and(target, Bitboard.bit(dest)), 0);
            ebool hot = FHE.ne(FHE.and(target, Bitboard.ring(dest, HuntRules.HOT_RADIUS)), 0);
            ebool warm = FHE.ne(FHE.and(target, Bitboard.ring(dest, HuntRules.WARM_RADIUS)), 0);
            ebool cool = FHE.ne(FHE.and(target, Bitboard.ring(dest, HuntRules.COOL_RADIUS)), 0);
            result = FHE.add(FHE.add(FHE.asEuint8(hot), FHE.asEuint8(warm)), FHE.asEuint8(cool));
            FHE.allow(result, msg.sender);
        } else {
            hit = FHE.ne(FHE.and(target, Bitboard.ring(dest, HuntRules.NET_RADIUS)), 0);
            result = FHE.asEuint8(hit);
        }
        euint64 targetAfter = FHE.select(hit, target, _afterMove(hunt.level, target, dest, draw));

        FHE.makePubliclyDecryptable(hit);
        FHE.allowThis(draw);
        FHE.allowThis(result);
        FHE.allowThis(hit);
        FHE.allowThis(targetAfter);
        _turns[huntId].push(TurnLog(dest, action, draw, result, hit, targetAfter));

        hunt.hunter = dest;
        hunt.target = targetAfter;
        hunt.turn += 1;
        emit TurnPlayed(huntId, hunt.turn, dest, action, FHE.toBytes32(result), FHE.toBytes32(hit));
    }

    /// @notice Ends the hunt from its last turn's public outcome: a hit captures, a miss on the final turn
    /// escapes. Anyone may submit the KMS proof.
    function finish(uint256 huntId, bool hit, bytes calldata proof) external {
        Hunt storage hunt = _hunts[huntId];
        if (hunt.status != Status.Active) revert WrongStatus(hunt.status);
        if (hunt.turn == 0 || (!hit && hunt.turn < HuntRules.MAX_TURNS)) revert NotFinalTurn();
        _checkLastHit(huntId, hunt.turn, hit, proof);
        _end(huntId, hunt, hit ? Status.Captured : Status.Escaped);
    }

    function abandon(uint256 huntId) external {
        Hunt storage hunt = _hunts[huntId];
        if (hunt.player != msg.sender) revert NotPlayer();
        if (hunt.status != Status.Active) revert WrongStatus(hunt.status);
        _end(huntId, hunt, Status.Abandoned);
    }

    // ───────────────────────────── audit ─────────────────────────────

    /// @notice Verifies the KMS signatures over the decrypted transcript, then re-executes HuntRules on it:
    /// the spawn, every clue, every hit and every target move must match. The verdict is recorded rather than
    /// reverted so a mismatch is itself public evidence.
    function audit(uint256 huntId, bytes calldata cleartexts, bytes calldata decryptionProof) external {
        Hunt storage hunt = _hunts[huntId];
        if (!_isOver(hunt.status)) revert WrongStatus(hunt.status);
        if (hunt.audit != Audit.None) revert AlreadyAudited();
        FHE.checkSignatures(transcriptHandles(huntId), cleartexts, decryptionProof);

        uint256 mismatch = _replay(huntId, hunt.level, cleartexts);
        bool consistent = mismatch == type(uint256).max;
        hunt.audit = consistent ? Audit.Consistent : Audit.Inconsistent;
        emit HuntAudited(huntId, consistent, mismatch);
    }

    // ───────────────────────────── views ─────────────────────────────

    /// @notice Handle order: spawnIndex, start, then per turn: draw, result, hit, targetAfter.
    function transcriptHandles(uint256 huntId) public view returns (bytes32[] memory handles) {
        Hunt storage hunt = _hunts[huntId];
        TurnLog[] storage turns = _turns[huntId];
        handles = new bytes32[](2 + 4 * turns.length);
        handles[0] = FHE.toBytes32(hunt.spawnIndex);
        handles[1] = FHE.toBytes32(hunt.start);
        for (uint256 t = 0; t < turns.length; t++) {
            handles[2 + 4 * t] = FHE.toBytes32(turns[t].draw);
            handles[3 + 4 * t] = FHE.toBytes32(turns[t].result);
            handles[4 + 4 * t] = FHE.toBytes32(turns[t].hit);
            handles[5 + 4 * t] = FHE.toBytes32(turns[t].targetAfter);
        }
    }

    function huntOf(
        uint256 huntId
    )
        external
        view
        returns (
            address player,
            uint8 level,
            uint8 hunter,
            uint8 turn,
            uint8 netsUsed,
            Status status,
            Audit verdict
        )
    {
        Hunt storage hunt = _hunts[huntId];
        return (hunt.player, hunt.level, hunt.hunter, hunt.turn, hunt.netsUsed, hunt.status, hunt.audit);
    }

    function turnOf(
        uint256 huntId,
        uint256 index
    )
        external
        view
        returns (uint8 hunter, uint8 action, bytes32 draw, bytes32 result, bytes32 hit, bytes32 targetAfter)
    {
        TurnLog storage t = _turns[huntId][index];
        return (
            t.hunter,
            t.action,
            FHE.toBytes32(t.draw),
            FHE.toBytes32(t.result),
            FHE.toBytes32(t.hit),
            FHE.toBytes32(t.targetAfter)
        );
    }

    function targetHandle(uint256 huntId) external view returns (bytes32) {
        return FHE.toBytes32(_hunts[huntId].target);
    }

    // ─────────────────────────── internals ───────────────────────────

    function _district() private view returns (HuntRules.District memory) {
        return HuntRules.District(walk, hunterStart, spawns);
    }

    function _checkLastHit(uint256 huntId, uint8 turn, bool hit, bytes calldata proof) private {
        bytes32[] memory handles = new bytes32[](1);
        handles[0] = FHE.toBytes32(_turns[huntId][turn - 1].hit);
        FHE.checkSignatures(handles, abi.encode(hit), proof);
    }

    function _end(uint256 huntId, Hunt storage hunt, Status status) private {
        hunt.status = status;
        FHE.makePubliclyDecryptable(hunt.spawnIndex);
        FHE.makePubliclyDecryptable(hunt.start);
        TurnLog[] storage turns = _turns[huntId];
        for (uint256 t = 0; t < turns.length; t++) {
            FHE.makePubliclyDecryptable(turns[t].draw);
            FHE.makePubliclyDecryptable(turns[t].result);
            FHE.makePubliclyDecryptable(turns[t].targetAfter);
        }
        emit HuntEnded(huntId, status, hunt.turn, transcriptHandles(huntId));
    }

    function _isOver(Status status) private pure returns (bool) {
        return status == Status.Captured || status == Status.Escaped || status == Status.Abandoned;
    }

    function _spawnBoard(euint8 index) private returns (euint64 board) {
        uint8 last = HuntRules.SPAWN_COUNT - 1;
        board = FHE.asEuint64(Bitboard.bit(uint8(spawns >> (8 * last))));
        for (uint8 k = last; k > 0; k--) {
            uint8 cell = uint8(spawns >> (8 * (k - 1)));
            board = FHE.select(FHE.eq(index, k - 1), FHE.asEuint64(Bitboard.bit(cell)), board);
        }
    }

    /// @dev Where the target goes if this turn missed. The level is public, so branching on it reveals nothing;
    /// within a level the operation graph never depends on hidden values.
    function _afterMove(uint8 level, euint64 target, uint8 hunter, euint8 draw) private returns (euint64) {
        if (level == HuntRules.LEVEL_PACKAGE) return target;
        euint64 moved = _moveTarget(target, hunter, draw);
        if (level == HuntRules.LEVEL_COURIER) return moved;
        ebool hears = FHE.ne(FHE.and(target, Bitboard.ring(hunter, HuntRules.HEAR_RADIUS)), 0);
        return FHE.select(hears, moved, target);
    }

    /// @dev HuntRules.moveTarget over ciphertexts. All four exits are evaluated and the draw picks, without
    /// branching, which clockwise priority order applies, so the op graph never depends on hidden values.
    function _moveTarget(euint64 target, uint8 hunter, euint8 draw) private returns (euint64) {
        uint64 safe = ~Bitboard.ring(hunter, HuntRules.DANGER_RADIUS);
        euint64[4] memory exits;
        ebool[4] memory open;
        exits[Bitboard.NORTH] = FHE.and(FHE.shr(target, 8), Bitboard.dirMask(Bitboard.NORTH, walk) & safe);
        exits[Bitboard.EAST] = FHE.and(FHE.shl(target, 1), Bitboard.dirMask(Bitboard.EAST, walk) & safe);
        exits[Bitboard.SOUTH] = FHE.and(FHE.shl(target, 8), Bitboard.dirMask(Bitboard.SOUTH, walk) & safe);
        exits[Bitboard.WEST] = FHE.and(FHE.shr(target, 1), Bitboard.dirMask(Bitboard.WEST, walk) & safe);
        for (uint8 dir = 0; dir < 4; dir++) open[dir] = FHE.ne(exits[dir], 0);

        euint64 chosen = _firstOpen(exits, open, target, 3);
        for (uint8 rho = 3; rho > 0; rho--) {
            chosen = FHE.select(FHE.eq(draw, rho - 1), _firstOpen(exits, open, target, rho - 1), chosen);
        }
        return chosen;
    }

    function _firstOpen(
        euint64[4] memory exits,
        ebool[4] memory open,
        euint64 stay,
        uint8 first
    ) private returns (euint64 chosen) {
        chosen = stay;
        for (uint8 k = 4; k > 0; k--) {
            uint8 dir = (first + k - 1) % 4;
            chosen = FHE.select(open[dir], exits[dir], chosen);
        }
    }

    function _replay(uint256 huntId, uint8 level, bytes calldata words) private view returns (uint256 mismatch) {
        TurnLog[] storage turns = _turns[huntId];
        HuntRules.District memory d = _district();
        uint256 spawnIndex = _word(words, 0);
        if (spawnIndex >= HuntRules.SPAWN_COUNT) return 0;
        uint8 position = HuntRules.spawnCell(d, uint8(spawnIndex));
        if (_word(words, 1) != Bitboard.bit(position)) return 1;

        for (uint256 t = 0; t < turns.length; t++) {
            uint256 base = 2 + 4 * t;
            uint256 draw = _word(words, base);
            if (draw >= HuntRules.DRAW_BOUND) return base;
            uint8 hunter = turns[t].hunter;
            uint8 action = turns[t].action;
            bool hit = HuntRules.hits(action, position, hunter);
            uint8 expected = action == HuntRules.ACTION_SCAN ? HuntRules.scanBand(position, hunter) : (hit ? 1 : 0);
            if (_word(words, base + 1) != expected) return base + 1;
            if (_word(words, base + 2) != (hit ? 1 : 0)) return base + 2;
            if (!hit && HuntRules.runs(level, position, hunter)) {
                position = HuntRules.moveTarget(d.walk, position, hunter, uint8(draw));
            }
            if (_word(words, base + 3) != Bitboard.bit(position)) return base + 3;
        }
        return type(uint256).max;
    }

    function _word(bytes calldata data, uint256 index) private pure returns (uint256 value) {
        value = uint256(bytes32(data[32 * index:32 * index + 32]));
    }
}
