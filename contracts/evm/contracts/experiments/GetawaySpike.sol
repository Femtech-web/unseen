// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {FHE, ebool, euint8, euint64, externalEuint8} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaEthereumConfig} from "@fhevm/solidity/config/ZamaConfig.sol";
import {Bitboard} from "../board/Bitboard.sol";
import {HuntRules} from "../board/HuntRules.sol";

/// @title GetawaySpike — feasibility experiment, not a game contract.
/// @notice A hider seals an escape route: a spawn cell, then one position per turn, each at most one street from
/// the last. The contract checks the route is legal without anyone reading it, then one named hunter plays
/// HuntArena's turns against it. Measures what sealing, checking and playing cost before any real build.
contract GetawaySpike is ZamaEthereumConfig {
    /// @dev HuntRules.MAX_TURNS; array lengths need a literal.
    uint8 internal constant STEPS = 8;

    enum Status {
        None,
        Sealed,
        Active,
        Caught,
        Escaped
    }

    struct Chase {
        address hider;
        address hunter;
        uint8 hunterAt;
        uint8 turn;
        uint8 netsUsed;
        Status status;
        ebool legal;
        euint64[STEPS] route;
        ebool[STEPS] hits;
        euint8[STEPS] results;
    }

    uint64 public immutable walk;
    uint8 public immutable hunterStart;
    uint64 public immutable spawnMask;

    uint256 public chaseCount;
    mapping(uint256 chaseId => Chase) private _chases;

    event Sealed(uint256 indexed chaseId, address indexed hider, address indexed hunter, bytes32 legal);
    event TurnPlayed(uint256 indexed chaseId, uint8 turn, uint8 hunter, uint8 action, bytes32 result, bytes32 hit);
    event Ended(uint256 indexed chaseId, Status status, bytes32[] route);

    error NotHunter();
    error WrongStatus(Status status);
    error OutOfReach(uint8 from, uint8 dest);
    error UnknownAction(uint8 action);
    error NoNetsLeft();
    error NotFinalTurn();

    constructor(uint64 walk_, uint8 hunterStart_, uint64 spawns_) {
        HuntRules.validate(HuntRules.District(walk_, hunterStart_, spawns_));
        walk = walk_;
        hunterStart = hunterStart_;
        uint64 mask;
        for (uint8 k = 0; k < HuntRules.SPAWN_COUNT; k++) mask |= Bitboard.bit(uint8(spawns_ >> (8 * k)));
        spawnMask = mask;
    }

    /// @notice Seal a route for `hunter`. `cells[0]` must be a spawn and each later cell the same street or a
    /// neighbouring one. Legality is computed under encryption and published as a single bit; the route itself
    /// is readable only by the hider until the chase ends.
    function seal(address hunter, externalEuint8[STEPS] calldata cells, bytes calldata proof) external returns (uint256 chaseId) {
        chaseId = ++chaseCount;
        Chase storage chase = _chases[chaseId];
        chase.hider = msg.sender;
        chase.hunter = hunter;
        chase.hunterAt = hunterStart;
        chase.status = Status.Sealed;

        euint64 previous;
        ebool legal;
        for (uint8 k = 0; k < STEPS; k++) {
            // 1 << cell is one-hot for any input; a cell off the streets fails the checks below.
            euint64 at = FHE.shl(FHE.asEuint64(uint64(1)), FHE.fromExternal(cells[k], proof));
            ebool ok = k == 0 ? FHE.ne(FHE.and(at, spawnMask), 0) : FHE.ne(FHE.and(at, _stayOrStep(previous)), 0);
            legal = k == 0 ? ok : FHE.and(legal, ok);
            FHE.allowThis(at);
            FHE.allow(at, msg.sender);
            chase.route[k] = at;
            previous = at;
        }
        FHE.allowThis(legal);
        FHE.makePubliclyDecryptable(legal);
        chase.legal = legal;
        emit Sealed(chaseId, msg.sender, hunter, FHE.toBytes32(legal));
    }

    /// @notice HuntArena's turn against the sealed route. The first turn carries the KMS proof that the route is
    /// legal; each later turn carries the proof that the previous one missed.
    function play(uint256 chaseId, uint8 dest, uint8 action, bytes calldata proof) external {
        Chase storage chase = _chases[chaseId];
        if (chase.hunter != msg.sender) revert NotHunter();
        if (chase.status != Status.Sealed && chase.status != Status.Active) revert WrongStatus(chase.status);
        if (chase.turn == STEPS) revert WrongStatus(chase.status);
        if (!Bitboard.has(Bitboard.reach(chase.hunterAt, HuntRules.MOVE_RANGE, walk), dest)) revert OutOfReach(chase.hunterAt, dest);
        if (action > HuntRules.ACTION_CATCH) revert UnknownAction(action);
        if (action == HuntRules.ACTION_CATCH) {
            if (chase.netsUsed == HuntRules.NETS) revert NoNetsLeft();
            chase.netsUsed += 1;
        }
        if (chase.turn == 0) {
            _check(FHE.toBytes32(chase.legal), true, proof);
            chase.status = Status.Active;
        } else {
            _check(FHE.toBytes32(chase.hits[chase.turn - 1]), false, proof);
        }

        euint64 target = chase.route[chase.turn];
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
        FHE.makePubliclyDecryptable(hit);
        FHE.allowThis(hit);
        FHE.allowThis(result);
        chase.hits[chase.turn] = hit;
        chase.results[chase.turn] = result;
        chase.hunterAt = dest;
        chase.turn += 1;
        emit TurnPlayed(chaseId, chase.turn, dest, action, FHE.toBytes32(result), FHE.toBytes32(hit));
    }

    /// @notice Ends the chase from its last turn's public outcome and opens the whole route. Anyone may call it.
    function finish(uint256 chaseId, bool hit, bytes calldata proof) external {
        Chase storage chase = _chases[chaseId];
        if (chase.status != Status.Active) revert WrongStatus(chase.status);
        if (!hit && chase.turn < STEPS) revert NotFinalTurn();
        _check(FHE.toBytes32(chase.hits[chase.turn - 1]), hit, proof);
        chase.status = hit ? Status.Caught : Status.Escaped;
        bytes32[] memory handles = new bytes32[](STEPS + chase.turn);
        for (uint8 k = 0; k < STEPS; k++) {
            FHE.makePubliclyDecryptable(chase.route[k]);
            handles[k] = FHE.toBytes32(chase.route[k]);
        }
        for (uint8 t = 0; t < chase.turn; t++) {
            FHE.makePubliclyDecryptable(chase.results[t]);
            handles[STEPS + t] = FHE.toBytes32(chase.results[t]);
        }
        emit Ended(chaseId, chase.status, handles);
    }

    function chaseOf(uint256 chaseId) external view returns (address hider, address hunter, uint8 hunterAt, uint8 turn, Status status, bytes32 legal) {
        Chase storage c = _chases[chaseId];
        return (c.hider, c.hunter, c.hunterAt, c.turn, c.status, FHE.toBytes32(c.legal));
    }

    function routeHandles(uint256 chaseId) external view returns (bytes32[STEPS] memory handles) {
        for (uint8 k = 0; k < STEPS; k++) handles[k] = FHE.toBytes32(_chases[chaseId].route[k]);
    }

    function hitHandle(uint256 chaseId, uint8 turn) external view returns (bytes32) {
        return FHE.toBytes32(_chases[chaseId].hits[turn]);
    }

    /// @dev The cell itself plus each open neighbouring street, as a mask over ciphertexts.
    function _stayOrStep(euint64 at) private returns (euint64) {
        euint64 vertical = FHE.or(FHE.and(FHE.shr(at, 8), walk), FHE.and(FHE.shl(at, 8), walk));
        euint64 east = FHE.and(FHE.shl(at, 1), Bitboard.dirMask(Bitboard.EAST, walk));
        euint64 west = FHE.and(FHE.shr(at, 1), Bitboard.dirMask(Bitboard.WEST, walk));
        return FHE.or(at, FHE.or(vertical, FHE.or(east, west)));
    }

    function _check(bytes32 handle, bool value, bytes calldata proof) private {
        bytes32[] memory handles = new bytes32[](1);
        handles[0] = handle;
        FHE.checkSignatures(handles, abi.encode(value), proof);
    }
}
