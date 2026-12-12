// SPDX-License-Identifier: BSD-3-Clause-Clear
pragma solidity ^0.8.27;

import {FHE, ebool, euint32, euint64, eaddress, externalEuint32} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaEthereumConfig} from "@fhevm/solidity/config/ZamaConfig.sol";
import {MarketNaira} from "./MarketNaira.sol";

/// @title Last Price: haggle with a trader whose lowest price nobody knows
/// @author Godswill Idolor
/// @notice Every stall has a trader with a hidden "last price" (the floor). The floor is an encrypted random
/// number drawn onchain, so no person and no server ever sees it while the stall is open. Every player
/// bargains with the same trader: an offer is sent encrypted, the contract compares it with the floor under
/// FHE, and only the player who made the offer can read the answer (deal or no deal). A deal is paid for in
/// Market Naira, an ERC-7984 confidential token: the price leaves the buyer's purse as an encrypted amount, so
/// nobody watching can tell who bought or for how much. When the stall closes, the floor and the best deal are
/// decrypted publicly and the decryption is verified onchain.
contract LastPrice is ZamaEthereumConfig {
    /// @notice Offers one player may make at one stall.
    uint8 public constant MAX_OFFERS = 3;
    /// @notice Paid once per player per stall, with the first offer.
    uint256 public constant ENTRY_FEE = 0.0001 ether;
    /// @notice The part of every entry fee that is stall rent. The rest goes into the stall's pot.
    uint256 public constant STALL_RENT = ENTRY_FEE / 2;

    struct Stall {
        uint32 ask; // the trader's opening price, public
        uint32 lowest; // the floor is never below this, public
        uint32 span; // the floor is lowest + a random number below span (a power of two), public
        uint64 closesAt;
        uint32 visitors;
        uint32 gone; // visitors who said they are finished
        uint256 pot; // entry fees of this stall, paid to the best buyer at closing
        bool revealRequested;
        bool closed;
        euint32 floor; // the trader's last price
        euint32 best; // lowest accepted offer so far
        eaddress bestBuyer; // who made it
        uint32 floorClear; // set when the stall is closed
        uint32 bestClear; // set when the stall is closed, 0 if nobody got a deal
        address bestBuyerClear;
    }

    struct Visit {
        uint8 offers;
        bool walked;
        bool left; // the player has finished at this stall
        ebool done; // the player already has a deal
        ebool lastAnswer; // answer to the last offer
        ebool calledBack; // answer to walking away
        euint32 lastOffer;
        euint32 paid; // the price the player bought at, 0 if no deal
    }

    /// @notice The confidential play money deals are paid in. Deployed by this contract, which is its only minter.
    MarketNaira public immutable naira;

    /// @notice Pots nobody won (no deal at the stall). They are added to the next stall that opens.
    uint256 public carry;
    /// @notice Stall rent collected so far. No function pays it out: it is gone for whoever paid it.
    uint256 public rent;

    Stall[] private _stalls;
    mapping(uint256 stallId => mapping(address player => Visit)) private _visits;

    /// @notice A stall opened and its floor was drawn. The floor itself is not in the event: it is encrypted.
    /// @param stallId the new stall
    /// @param ask the opening price shown to players
    /// @param lowest the least the floor can be
    /// @param span the width of the floor's range
    /// @param closesAt when the stall stops taking offers
    event StallOpened(uint256 indexed stallId, uint32 ask, uint32 lowest, uint32 span, uint64 closesAt);
    /// @notice A player made a sealed offer. Neither the amount nor the answer is in the event.
    /// @param stallId the stall
    /// @param player who offered
    /// @param offerNumber the player's first, second or third offer at this stall
    event OfferMade(uint256 indexed stallId, address indexed player, uint8 offerNumber);
    /// @notice A player used their one walk-away.
    /// @param stallId the stall
    /// @param player who walked away
    event WalkedAway(uint256 indexed stallId, address indexed player);
    /// @notice A player finished at a stall.
    /// @param stallId the stall
    /// @param player who left
    event Left(uint256 indexed stallId, address indexed player);
    /// @notice The stall shut and its floor, best deal and best buyer were marked for public decryption.
    /// @param stallId the stall
    event RevealRequested(uint256 indexed stallId);
    /// @notice The stall closed with values Zama's KMS signed.
    /// @param stallId the stall
    /// @param floor the trader's last price
    /// @param best the lowest accepted offer, 0 if nobody got a deal
    /// @param bestBuyer who made it, the zero address if nobody did
    event StallClosed(uint256 indexed stallId, uint32 floor, uint32 best, address bestBuyer);
    /// @notice The pot was paid to the best buyer.
    /// @param stallId the stall
    /// @param winner the best buyer
    /// @param amount wei paid
    event PotPaid(uint256 indexed stallId, address indexed winner, uint256 amount);
    /// @notice Nobody got a deal, so the pot was kept for the next stall that opens.
    /// @param stallId the stall
    /// @param amount wei carried over
    event PotCarried(uint256 indexed stallId, uint256 amount);

    error BadStall();
    error StallShut();
    error StallStillOpen();
    error NoOffersLeft();
    error NothingToWalkFrom();
    error AlreadyWalked();
    error AlreadyLeft();
    error NeverVisited();
    error RevealNotRequested();
    error AlreadyRequested();
    error BadRange();
    error WrongFee();

    constructor() {
        naira = new MarketNaira();
    }

    /// @notice Open a stall. Anyone can: the trader's price is drawn by the chain, so the opener learns nothing.
    /// @param ask the opening price shown to players
    /// @param lowest the least the floor can be
    /// @param span the width of the floor's range, a power of two; the floor is in [lowest, lowest + span)
    /// @param duration seconds the stall stays open
    /// @return stallId the number of the new stall
    function openStall(uint32 ask, uint32 lowest, uint32 span, uint64 duration) external returns (uint256 stallId) {
        if (span < 2 || (span & (span - 1)) != 0) revert BadRange();
        if (uint256(lowest) + span > ask || duration == 0) revert BadRange();

        stallId = _stalls.length;
        Stall storage s = _stalls.push();
        s.ask = ask;
        s.lowest = lowest;
        s.span = span;
        s.closesAt = uint64(block.timestamp) + duration;
        s.pot = carry;
        carry = 0;

        s.floor = FHE.add(FHE.randEuint32(span), lowest);
        s.best = FHE.asEuint32(0);
        s.bestBuyer = FHE.asEaddress(address(0));
        FHE.allowThis(s.floor);
        FHE.allowThis(s.best);
        FHE.allowThis(s.bestBuyer);

        emit StallOpened(stallId, ask, lowest, span, s.closesAt);
    }

    /// @notice Make a sealed offer. Only the caller can decrypt the answer.
    /// @dev A deal is final: the first accepted offer is the price paid, later offers change nothing.
    /// The first offer at a stall carries ENTRY_FEE, later offers carry nothing. Half of the fee goes into the
    /// pot the best buyer wins. The other half is stall rent that never comes back, so probing the price with
    /// many throwaway keys costs half a fee per key even for someone who ends up winning the pot.
    /// @param stallId the stall to bargain at
    /// @param encryptedOffer the offer, encrypted by the player for this contract
    /// @param inputProof the proof that comes with the encrypted offer
    function offer(uint256 stallId, externalEuint32 encryptedOffer, bytes calldata inputProof) external payable {
        Stall storage s = _open(stallId);
        Visit storage v = _visits[stallId][msg.sender];
        if (v.left) revert AlreadyLeft();
        if (v.offers >= MAX_OFFERS) revert NoOffersLeft();

        if (msg.value != (v.offers == 0 ? ENTRY_FEE : 0)) revert WrongFee();
        if (v.offers == 0) {
            s.pot += msg.value - STALL_RENT;
            rent += STALL_RENT;
            s.visitors++;
            v.done = FHE.asEbool(false);
            v.paid = FHE.asEuint32(0);
            naira.givePurse(msg.sender); // the starting purse, once per buyer
        }
        v.offers++;

        euint32 amount = FHE.fromExternal(encryptedOffer, inputProof);
        // The trader takes any offer at or above the floor, unless this player already bought.
        ebool accepted = FHE.and(FHE.le(s.floor, amount), FHE.not(v.done));

        // Pay her. The amount moved is the offer if she accepted it and zero if she did not, and it is
        // encrypted either way, so the token transfer looks the same from outside in both cases. If the purse
        // cannot cover an accepted offer the token moves nothing, and then there is no deal.
        euint64 due = FHE.select(accepted, FHE.asEuint64(amount), FHE.asEuint64(0));
        FHE.allowTransient(due, address(naira));
        euint64 moved = naira.confidentialTransferFrom(msg.sender, address(this), due);
        ebool deal = FHE.and(accepted, FHE.eq(moved, due));

        v.paid = FHE.select(deal, amount, v.paid);
        v.done = FHE.or(v.done, deal);
        v.lastAnswer = deal;
        v.lastOffer = amount;

        // Best deal of the stall: the lowest accepted price, first come first served on ties.
        ebool better = FHE.and(deal, FHE.or(FHE.eq(s.best, 0), FHE.lt(amount, s.best)));
        s.best = FHE.select(better, amount, s.best);
        s.bestBuyer = FHE.select(better, FHE.asEaddress(msg.sender), s.bestBuyer);

        FHE.allowThis(v.paid);
        FHE.allowThis(v.done);
        FHE.allowThis(v.lastAnswer);
        FHE.allowThis(v.lastOffer);
        FHE.allowThis(s.best);
        FHE.allowThis(s.bestBuyer);
        FHE.allow(v.lastAnswer, msg.sender);
        FHE.allow(v.paid, msg.sender);

        emit OfferMade(stallId, msg.sender, v.offers);
    }

    /// @notice Walk away, once. The trader calls you back only if your last offer was close to the floor
    /// (within an eighth of the range). Only the caller can decrypt whether they were called back.
    /// @param stallId the stall to walk away from
    function walkAway(uint256 stallId) external {
        Stall storage s = _open(stallId);
        Visit storage v = _visits[stallId][msg.sender];
        if (v.left) revert AlreadyLeft();
        if (v.offers == 0) revert NothingToWalkFrom();
        if (v.walked) revert AlreadyWalked();
        v.walked = true;

        // lastOffer + span/8 >= floor, and no deal yet. Offers and the floor are far below 2^32, so no overflow.
        ebool close = FHE.le(s.floor, FHE.add(v.lastOffer, s.span / 8));
        v.calledBack = FHE.and(close, FHE.not(v.done));
        FHE.allowThis(v.calledBack);
        FHE.allow(v.calledBack, msg.sender);

        emit WalkedAway(stallId, msg.sender);
    }

    /// @notice Say you are finished at this stall. When every visitor has left, the stall shuts early and the
    /// reveal starts in the same transaction, so nobody waits for closing time at an empty stall.
    /// @param stallId the stall to leave
    function leave(uint256 stallId) external {
        Stall storage s = _open(stallId);
        Visit storage v = _visits[stallId][msg.sender];
        if (v.offers == 0) revert NeverVisited();
        if (v.left) revert AlreadyLeft();
        v.left = true;
        s.gone++;
        emit Left(stallId, msg.sender);

        if (s.gone == s.visitors) _reveal(stallId, s);
    }

    /// @notice After closing time, anyone can ask for the floor and the best deal to be decrypted publicly.
    /// @param stallId the stall to reveal
    function requestReveal(uint256 stallId) external {
        if (stallId >= _stalls.length) revert BadStall();
        Stall storage s = _stalls[stallId];
        if (block.timestamp < s.closesAt) revert StallStillOpen();
        if (s.revealRequested) revert AlreadyRequested();
        _reveal(stallId, s);
    }

    /// @dev Shuts the stall and marks its three encrypted values as publicly decryptable.
    function _reveal(uint256 stallId, Stall storage s) private {
        s.revealRequested = true;

        FHE.makePubliclyDecryptable(s.floor);
        FHE.makePubliclyDecryptable(s.best);
        FHE.makePubliclyDecryptable(s.bestBuyer);

        emit RevealRequested(stallId);
    }

    /// @notice Close the stall with the decrypted values. Reverts unless Zama's KMS signed exactly these values.
    /// @param stallId the stall to close
    /// @param abiEncodedCleartexts the floor, the best deal and the best buyer, ABI-encoded in that order
    /// @param decryptionProof the KMS signatures over those values
    function closeStall(uint256 stallId, bytes calldata abiEncodedCleartexts, bytes calldata decryptionProof) external {
        if (stallId >= _stalls.length) revert BadStall();
        Stall storage s = _stalls[stallId];
        if (!s.revealRequested) revert RevealNotRequested();
        if (s.closed) revert StallShut();

        bytes32[] memory handles = new bytes32[](3);
        handles[0] = FHE.toBytes32(s.floor);
        handles[1] = FHE.toBytes32(s.best);
        handles[2] = FHE.toBytes32(s.bestBuyer);
        FHE.checkSignatures(handles, abiEncodedCleartexts, decryptionProof);

        (uint32 floorClear, uint32 bestClear, address bestBuyerClear) = abi.decode(
            abiEncodedCleartexts,
            (uint32, uint32, address)
        );
        s.closed = true;
        s.floorClear = floorClear;
        s.bestClear = bestClear;
        s.bestBuyerClear = bestBuyerClear;

        emit StallClosed(stallId, floorClear, bestClear, bestBuyerClear);

        // The lowest deal takes the pot. With no deal, or a winner that cannot receive it, the pot moves on
        // to the next stall. The pot stays recorded on the stall as what was at stake.
        uint256 pot = s.pot;
        bool paid;
        if (bestBuyerClear != address(0) && pot > 0) {
            (paid, ) = bestBuyerClear.call{value: pot}("");
        }
        if (paid) {
            emit PotPaid(stallId, bestBuyerClear, pot);
        } else if (pot > 0) {
            carry += pot;
            emit PotCarried(stallId, pot);
        }
    }

    // ---- views ----

    /// @notice How many stalls have been opened so far.
    /// @return the number of stalls; stall numbers run from 0 to this minus one
    function stallCount() external view returns (uint256) {
        return _stalls.length;
    }

    /// @notice Public facts about a stall. floor, best and bestBuyer are zero until the stall is closed.
    /// @param stallId the stall
    /// @return ask the opening price
    /// @return lowest the least the floor can be
    /// @return span the width of the floor's range
    /// @return closesAt when the stall stops taking offers
    /// @return visitors players who made at least one offer
    /// @return gone visitors who have left
    /// @return revealRequested whether the stall has shut and the reveal has started
    /// @return closed whether the verified result is in
    /// @return floor the trader's last price, once closed
    /// @return best the lowest accepted offer, once closed
    /// @return bestBuyer who made it, once closed
    function stallInfo(
        uint256 stallId
    )
        external
        view
        returns (
            uint32 ask,
            uint32 lowest,
            uint32 span,
            uint64 closesAt,
            uint32 visitors,
            uint32 gone,
            bool revealRequested,
            bool closed,
            uint32 floor,
            uint32 best,
            address bestBuyer
        )
    {
        if (stallId >= _stalls.length) revert BadStall();
        Stall storage s = _stalls[stallId];
        return (
            s.ask,
            s.lowest,
            s.span,
            s.closesAt,
            s.visitors,
            s.gone,
            s.revealRequested,
            s.closed,
            s.floorClear,
            s.bestClear,
            s.bestBuyerClear
        );
    }

    /// @notice What is at stake at a stall: the pot share of its entry fees, plus any pot carried over.
    /// @param stallId the stall
    /// @return the pot in wei
    function potOf(uint256 stallId) external view returns (uint256) {
        if (stallId >= _stalls.length) revert BadStall();
        return _stalls[stallId].pot;
    }

    /// @notice The three encrypted handles of a stall, in the order closeStall checks them.
    /// @param stallId the stall
    /// @return floor the encrypted last price
    /// @return best the encrypted best deal
    /// @return bestBuyer the encrypted best buyer
    function stallHandles(uint256 stallId) external view returns (euint32 floor, euint32 best, eaddress bestBuyer) {
        if (stallId >= _stalls.length) revert BadStall();
        Stall storage s = _stalls[stallId];
        return (s.floor, s.best, s.bestBuyer);
    }

    /// @notice A player's visit. The encrypted answers can be decrypted only by that player.
    /// @param stallId the stall
    /// @param player the visitor
    /// @return offers how many offers the player has made here
    /// @return walked whether the walk-away is used
    /// @return left whether the player has finished here
    /// @return lastAnswer encrypted: was the last offer a deal
    /// @return calledBack encrypted: did she call the player back
    /// @return paid encrypted: the price the player bought at, 0 if no deal
    function visitOf(
        uint256 stallId,
        address player
    ) external view returns (uint8 offers, bool walked, bool left, ebool lastAnswer, ebool calledBack, euint32 paid) {
        Visit storage v = _visits[stallId][player];
        return (v.offers, v.walked, v.left, v.lastAnswer, v.calledBack, v.paid);
    }

    /// @dev The stall, if it exists and is still taking offers. Reverts otherwise.
    function _open(uint256 stallId) private view returns (Stall storage s) {
        if (stallId >= _stalls.length) revert BadStall();
        s = _stalls[stallId];
        if (block.timestamp >= s.closesAt || s.revealRequested) revert StallShut();
    }
}
