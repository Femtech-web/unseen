// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {FHE, ebool, euint8, euint64, externalEuint8} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaEthereumConfig} from "@fhevm/solidity/config/ZamaConfig.sol";
import {Bitboard} from "./board/Bitboard.sol";
import {HuntRules} from "./board/HuntRules.sol";

/// @title GetawayArena — hunt a friend's sealed escape route.
/// @notice A hider seals eight cells, one per hunter turn, and can go offline. The contract checks the route
/// is legal and answers every turn from it; no account is granted the route, not even the hider. The friend
/// takes the hunter's seat with a key from the challenge link. The rules are docs/getaway-spec.md.
contract GetawayArena is ZamaEthereumConfig {
    /// @dev HuntRules.MAX_TURNS; array lengths need a literal.
    uint8 internal constant STEPS = 8;
    uint256 public constant JOIN_WINDOW = 7 days;
    uint256 public constant TURN_WINDOW = 24 hours;
    /// @dev secp256k1n / 2: higher s values are the malleable twin of a valid signature.
    uint256 private constant HALF_N = 0x7FFFFFFFFFFFFFFFFFFFFFFFFFFFFFFF5D576E7357A4501DDFE92F46681B20A0;

    enum Status {
        None,
        Sealed,
        Active,
        Caught,
        Escaped,
        GaveUp,
        TimedOut,
        Closed
    }

    enum Audit {
        None,
        Consistent,
        Inconsistent
    }

    struct Chase {
        address hider;
        address seat;
        address hunter;
        uint64 sealedAt;
        uint64 lastTurnAt;
        uint8 hunterAt;
        uint8 turn;
        uint8 netsUsed;
        Status status;
        Audit audit;
        bool opened;
        ebool legal;
        euint64[STEPS] route;
    }

    struct TurnLog {
        uint8 hunter;
        uint8 action;
        /// @dev Scan band (0 cold … 3 hot), private to the hunter; or the net result.
        euint8 result;
        /// @dev Publicly decryptable from the moment it is computed.
        ebool hit;
    }

    /// @notice Everything public about a chase, for clients and the examiner.
    struct ChaseInfo {
        address hider;
        address seat;
        address hunter;
        uint64 sealedAt;
        uint64 lastTurnAt;
        uint8 hunterAt;
        uint8 turn;
        uint8 netsUsed;
        Status status;
        Audit verdict;
        bool opened;
        bytes32 legal;
    }

    uint64 public immutable walk;
    uint8 public immutable hunterStart;
    uint64 public immutable hideouts;

    mapping(uint64 chaseId => Chase) private _chases;
    mapping(uint64 chaseId => TurnLog[]) private _turns;

    event ChaseSealed(uint64 indexed chaseId, address indexed hider, address seat, bytes32 legal);
    event SeatTaken(uint64 indexed chaseId, address indexed hunter);
    event TurnPlayed(uint64 indexed chaseId, uint8 turn, uint8 hunter, uint8 action, bytes32 result, bytes32 hit);
    /// @notice The route and every result are now open to public decryption.
    event RecordOpened(uint64 indexed chaseId, uint8 turns, bytes32[] record);
    event ChaseEnded(uint64 indexed chaseId, Status status);
    event ChaseAudited(uint64 indexed chaseId, bool consistent, uint256 firstMismatch);

    error ZeroSeat();
    error ChaseExists(uint64 chaseId);
    error WrongStatus(Status status);
    error TooLate();
    error TooEarly();
    error SelfChase();
    error BadSeatSignature();
    error NotHunter();
    error NoTurnsLeft();
    error OutOfReach(uint8 from, uint8 dest);
    error UnknownAction(uint8 action);
    error NoNetsLeft();
    error NotOpen();
    error AlreadyAudited();

    constructor(uint64 walk_, uint8 hunterStart_, uint64 spawns_) {
        HuntRules.validate(HuntRules.District(walk_, hunterStart_, spawns_));
        walk = walk_;
        hunterStart = hunterStart_;
        uint64 mask;
        for (uint8 k = 0; k < HuntRules.SPAWN_COUNT; k++) mask |= Bitboard.bit(uint8(spawns_ >> (8 * k)));
        hideouts = mask;
    }

    // ───────────────────────────── play ─────────────────────────────

    /// @notice Seal a route: `cells[0]` a hideout, each later cell the same street or a neighbouring one.
    /// Legality is computed under encryption and published as one bit. The chase ID depends only on the
    /// hider and the seat, so the link can be shared before this transaction is mined.
    function seal(address seat, externalEuint8[STEPS] calldata cells, bytes calldata inputProof) external returns (uint64 chaseId) {
        if (seat == address(0)) revert ZeroSeat();
        chaseId = chaseIdOf(msg.sender, seat);
        Chase storage chase = _chases[chaseId];
        if (chase.status != Status.None) revert ChaseExists(chaseId);
        chase.hider = msg.sender;
        chase.seat = seat;
        chase.sealedAt = uint64(block.timestamp);
        chase.hunterAt = hunterStart;
        chase.status = Status.Sealed;

        euint64 previous;
        ebool legal;
        for (uint8 k = 0; k < STEPS; k++) {
            // 1 << v is one-hot for any input (the shift is taken mod 64); a cell off the route fails below.
            euint64 at = FHE.shl(FHE.asEuint64(uint64(1)), FHE.fromExternal(cells[k], inputProof));
            ebool ok = k == 0 ? FHE.ne(FHE.and(at, hideouts), 0) : FHE.ne(FHE.and(at, _stayOrStep(previous)), 0);
            legal = k == 0 ? ok : FHE.and(legal, ok);
            FHE.allowThis(at);
            chase.route[k] = at;
            previous = at;
        }
        FHE.allowThis(legal);
        FHE.makePubliclyDecryptable(legal);
        chase.legal = legal;
        emit ChaseSealed(chaseId, msg.sender, seat, FHE.toBytes32(legal));
    }

    /// @notice One hunter turn against the sealed route. Turn 1 takes the seat with `seatSig` and carries the
    /// KMS proof that the route is legal; each later turn carries the proof that the previous one missed.
    function play(uint64 chaseId, uint8 dest, uint8 action, bytes calldata proof, bytes calldata seatSig) external {
        Chase storage chase = _chases[chaseId];
        uint8 turn = chase.turn;
        _admit(chaseId, chase, seatSig);
        if (!Bitboard.has(Bitboard.reach(chase.hunterAt, HuntRules.MOVE_RANGE, walk), dest)) revert OutOfReach(chase.hunterAt, dest);
        if (action > HuntRules.ACTION_CATCH) revert UnknownAction(action);
        if (action == HuntRules.ACTION_CATCH) {
            if (chase.netsUsed == HuntRules.NETS) revert NoNetsLeft();
            chase.netsUsed += 1;
        }
        if (turn == 0) {
            _check(chase.legal, true, proof);
            chase.hunter = msg.sender;
            chase.status = Status.Active;
            emit SeatTaken(chaseId, msg.sender);
        } else {
            _check(_turns[chaseId][turn - 1].hit, false, proof);
        }

        (ebool hit, euint8 result) = _answer(chase.route[turn], dest, action);
        _turns[chaseId].push(TurnLog(dest, action, result, hit));

        chase.hunterAt = dest;
        chase.turn = turn + 1;
        chase.lastTurnAt = uint64(block.timestamp);
        emit TurnPlayed(chaseId, turn + 1, dest, action, FHE.toBytes32(result), FHE.toBytes32(hit));
        // The chase ends on this turn whatever its outcome, so the reveal need not wait for finish.
        if (turn + 1 == STEPS) _open(chaseId, chase);
    }

    /// @notice Ends an active chase from its last turn's public hit bit. A hit is a catch; a miss ends it as an
    /// escape on turn 8, as giving up when the hunter sends it, or as a time-out once TURN_WINDOW has passed.
    function finish(uint64 chaseId, bool hit, bytes calldata proof) external {
        Chase storage chase = _chases[chaseId];
        if (chase.status != Status.Active) revert WrongStatus(chase.status);
        Status outcome;
        if (hit) outcome = Status.Caught;
        else if (chase.turn == STEPS) outcome = Status.Escaped;
        else if (msg.sender == chase.hunter) outcome = Status.GaveUp;
        else if (block.timestamp >= chase.lastTurnAt + TURN_WINDOW) outcome = Status.TimedOut;
        else revert TooEarly();
        _check(_turns[chaseId][chase.turn - 1].hit, hit, proof);
        chase.status = outcome;
        if (!chase.opened) _open(chaseId, chase);
        emit ChaseEnded(chaseId, outcome);
    }

    /// @notice Withdraws a chase nobody has started: the hider at any time, anyone once JOIN_WINDOW has passed.
    /// No clue was ever given, so nothing is opened.
    function close(uint64 chaseId) external {
        Chase storage chase = _chases[chaseId];
        if (chase.status != Status.Sealed) revert WrongStatus(chase.status);
        if (msg.sender != chase.hider && block.timestamp < chase.sealedAt + JOIN_WINDOW) revert TooEarly();
        chase.status = Status.Closed;
        emit ChaseEnded(chaseId, Status.Closed);
    }

    // ───────────────────────────── audit ─────────────────────────────

    /// @notice Verifies the KMS signatures over the opened record, then re-executes the rules on it: the
    /// route's legality, every clue and every hit must match. The verdict is recorded, not reverted, so a
    /// mismatch is itself public evidence.
    function audit(uint64 chaseId, bytes calldata cleartexts, bytes calldata decryptionProof) external {
        Chase storage chase = _chases[chaseId];
        if (!chase.opened) revert NotOpen();
        if (chase.audit != Audit.None) revert AlreadyAudited();
        FHE.checkSignatures(recordHandles(chaseId), cleartexts, decryptionProof);

        uint256 mismatch = _replay(chaseId, cleartexts);
        bool consistent = mismatch == type(uint256).max;
        chase.audit = consistent ? Audit.Consistent : Audit.Inconsistent;
        emit ChaseAudited(chaseId, consistent, mismatch);
    }

    // ───────────────────────────── views ─────────────────────────────

    function chaseIdOf(address hider, address seat) public pure returns (uint64) {
        return uint64(uint256(keccak256(abi.encode(hider, seat))) >> 192);
    }

    /// @notice What the seat key signs (EIP-191) to let `hunter` take the seat of `chaseId`.
    function seatDigest(uint64 chaseId, address hunter) public view returns (bytes32) {
        bytes32 claim = keccak256(abi.encode(block.chainid, address(this), chaseId, hunter));
        return keccak256(abi.encodePacked("\x19Ethereum Signed Message:\n32", claim));
    }

    /// @notice Handle order: legal, the 8 route cells, then per turn: result, hit.
    function recordHandles(uint64 chaseId) public view returns (bytes32[] memory handles) {
        Chase storage chase = _chases[chaseId];
        TurnLog[] storage turns = _turns[chaseId];
        handles = new bytes32[](1 + STEPS + 2 * turns.length);
        handles[0] = FHE.toBytes32(chase.legal);
        for (uint8 k = 0; k < STEPS; k++) handles[1 + k] = FHE.toBytes32(chase.route[k]);
        for (uint256 t = 0; t < turns.length; t++) {
            handles[1 + STEPS + 2 * t] = FHE.toBytes32(turns[t].result);
            handles[2 + STEPS + 2 * t] = FHE.toBytes32(turns[t].hit);
        }
    }

    function chaseOf(uint64 chaseId) external view returns (ChaseInfo memory) {
        Chase storage c = _chases[chaseId];
        return ChaseInfo(c.hider, c.seat, c.hunter, c.sealedAt, c.lastTurnAt, c.hunterAt, c.turn, c.netsUsed, c.status, c.audit, c.opened, FHE.toBytes32(c.legal));
    }

    function turnOf(uint64 chaseId, uint256 index) external view returns (uint8 hunter, uint8 action, bytes32 result, bytes32 hit) {
        TurnLog storage t = _turns[chaseId][index];
        return (t.hunter, t.action, FHE.toBytes32(t.result), FHE.toBytes32(t.hit));
    }

    function routeHandles(uint64 chaseId) external view returns (bytes32[STEPS] memory handles) {
        for (uint8 k = 0; k < STEPS; k++) handles[k] = FHE.toBytes32(_chases[chaseId].route[k]);
    }

    // ─────────────────────────── internals ───────────────────────────

    /// @dev Who may play this turn, and when: the seat key's holder on turn 1, then only the hunter.
    function _admit(uint64 chaseId, Chase storage chase, bytes calldata seatSig) private view {
        if (chase.turn == 0) {
            if (chase.status != Status.Sealed) revert WrongStatus(chase.status);
            if (block.timestamp >= chase.sealedAt + JOIN_WINDOW) revert TooLate();
            if (msg.sender == chase.hider) revert SelfChase();
            if (_signer(seatDigest(chaseId, msg.sender), seatSig) != chase.seat) revert BadSeatSignature();
        } else {
            if (chase.status != Status.Active) revert WrongStatus(chase.status);
            if (chase.turn == STEPS) revert NoTurnsLeft();
            if (block.timestamp >= chase.lastTurnAt + TURN_WINDOW) revert TooLate();
            if (msg.sender != chase.hunter) revert NotHunter();
        }
    }

    /// @dev HuntArena's turn over the hider's cell: a private band for a scan, a public hit bit either way.
    function _answer(euint64 target, uint8 dest, uint8 action) private returns (ebool hit, euint8 result) {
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
    }

    /// @dev The cell itself plus each neighbouring street, as a mask over ciphertexts.
    function _stayOrStep(euint64 at) private returns (euint64) {
        euint64 vertical = FHE.or(FHE.and(FHE.shr(at, 8), walk), FHE.and(FHE.shl(at, 8), walk));
        euint64 east = FHE.and(FHE.shl(at, 1), Bitboard.dirMask(Bitboard.EAST, walk));
        euint64 west = FHE.and(FHE.shr(at, 1), Bitboard.dirMask(Bitboard.WEST, walk));
        return FHE.or(at, FHE.or(vertical, FHE.or(east, west)));
    }

    function _check(ebool value, bool expected, bytes calldata proof) private {
        bytes32[] memory handles = new bytes32[](1);
        handles[0] = FHE.toBytes32(value);
        FHE.checkSignatures(handles, abi.encode(expected), proof);
    }

    function _signer(bytes32 digest, bytes calldata sig) private pure returns (address) {
        if (sig.length != 65) return address(0);
        bytes32 r = bytes32(sig[0:32]);
        bytes32 s = bytes32(sig[32:64]);
        if (uint256(s) > HALF_N) return address(0);
        return ecrecover(digest, uint8(sig[64]), r, s);
    }

    function _open(uint64 chaseId, Chase storage chase) private {
        chase.opened = true;
        for (uint8 k = 0; k < STEPS; k++) FHE.makePubliclyDecryptable(chase.route[k]);
        TurnLog[] storage turns = _turns[chaseId];
        for (uint256 t = 0; t < turns.length; t++) FHE.makePubliclyDecryptable(turns[t].result);
        emit RecordOpened(chaseId, chase.turn, recordHandles(chaseId));
    }

    function _replay(uint64 chaseId, bytes calldata words) private view returns (uint256) {
        uint8[STEPS] memory route;
        bool legal = true;
        for (uint8 k = 0; k < STEPS; k++) {
            uint256 mask = _word(words, 1 + k);
            if (mask == 0 || mask > type(uint64).max || mask & (mask - 1) != 0) return 1 + k;
            route[k] = Bitboard.indexOf(uint64(mask));
            uint64 allowed = k == 0 ? hideouts : _stayOrStepPlain(route[k - 1]);
            if (!Bitboard.has(allowed, route[k])) legal = false;
        }
        if (_word(words, 0) != (legal ? 1 : 0)) return 0;

        TurnLog[] storage turns = _turns[chaseId];
        for (uint256 t = 0; t < turns.length; t++) {
            uint8 target = route[t];
            uint8 hunter = turns[t].hunter;
            bool hit = HuntRules.hits(turns[t].action, target, hunter);
            uint256 expected = turns[t].action == HuntRules.ACTION_SCAN ? HuntRules.scanBand(target, hunter) : (hit ? 1 : 0);
            if (_word(words, 1 + STEPS + 2 * t) != expected) return 1 + STEPS + 2 * t;
            if (_word(words, 2 + STEPS + 2 * t) != (hit ? 1 : 0)) return 2 + STEPS + 2 * t;
        }
        return type(uint256).max;
    }

    function _stayOrStepPlain(uint8 cell) private view returns (uint64 mask) {
        mask = Bitboard.bit(cell);
        for (uint8 dir = 0; dir < 4; dir++) mask |= Bitboard.shift(Bitboard.bit(cell), dir) & Bitboard.dirMask(dir, walk);
    }

    function _word(bytes calldata data, uint256 index) private pure returns (uint256 value) {
        value = uint256(bytes32(data[32 * index:32 * index + 32]));
    }
}
