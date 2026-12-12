// SPDX-License-Identifier: BSD-3-Clause-Clear
pragma solidity ^0.8.27;

import {FHE} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaEthereumConfig} from "@fhevm/solidity/config/ZamaConfig.sol";
import {ERC7984} from "@openzeppelin/confidential-contracts/token/ERC7984/ERC7984.sol";

/// @title Market Naira: the play money buyers carry at Last Price
/// @author Godswill Idolor
/// @notice An ERC-7984 confidential token with no decimals, so one unit is one naira of game money. Balances and
/// transfer amounts are encrypted: a buyer can read their own purse, nobody else can. Every buyer is given the
/// same purse once. It has no value and is not the Nigerian naira.
contract MarketNaira is ERC7984, ZamaEthereumConfig {
    /// @notice What every buyer starts with.
    uint64 public constant PURSE = 60_000;

    /// @notice The game this money is spent at. It is the only address that hands out purses, and it is a
    /// standing operator, so paying the trader needs no approval transaction from the buyer.
    address public immutable market;

    /// @notice Whether a buyer has already been given a purse.
    mapping(address buyer => bool given) public hasPurse;

    error OnlyMarket();

    constructor() ERC7984("Market Naira", "mNGN", "") {
        market = msg.sender;
    }

    /// @notice No decimals: one unit is one naira of game money.
    /// @return always 0
    function decimals() public pure override returns (uint8) {
        return 0;
    }

    /// @notice The market may move a buyer's money, and only by the amount of an accepted offer (see
    /// LastPrice.offer). Everyone else needs the holder's approval, as in any ERC-7984 token.
    /// @param holder whose money
    /// @param spender who wants to move it
    /// @return whether spender may move holder's money
    function isOperator(address holder, address spender) public view override returns (bool) {
        return spender == market || super.isOperator(holder, spender);
    }

    /// @notice Gives a buyer the starting purse, once. A second call changes nothing.
    /// @param buyer who receives the purse
    function givePurse(address buyer) external {
        if (msg.sender != market) revert OnlyMarket();
        if (hasPurse[buyer]) return;
        hasPurse[buyer] = true;
        _mint(buyer, FHE.asEuint64(PURSE));
    }
}
