// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import "@openzeppelin/contracts/access/Ownable2Step.sol";
import "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";

/**
 * @title StealthTreasury
 * @notice Receives platform fees from P2P duels and sports pools, accumulating
 *         and auto-routing them to an air-gapped cold wallet.
 * @dev Enforces 2-step ownership transfer and reentrancy protection.
 */
contract StealthTreasury is Ownable2Step, ReentrancyGuard {
    using SafeERC20 for IERC20;

    /// @notice Air-gapped cold storage address where revenue is swept
    address public stealthColdWallet;

    /// @notice Native currency auto-sweep threshold (default: 0.1 ETH/BNB)
    uint256 public nativeSweepThreshold;

    /// @notice ERC-20 token auto-sweep threshold (default: 250 USDT/USDC in 18 decimals)
    uint256 public tokenSweepThreshold;

    /// @notice Mapping of authorized game contracts that can report fee deposits
    mapping(address => bool) public authorizedCallers;

    // Events
    event StealthWalletUpdated(address indexed oldWallet, address indexed newWallet);
    event SweepThresholdsUpdated(uint256 nativeThreshold, uint256 tokenThreshold);
    event CallerAuthorized(address indexed caller, bool status);
    event NativeFeeReceived(address indexed sender, uint256 amount);
    event TokenFeeReceived(address indexed token, address indexed sender, uint256 amount);
    event NativeFundsSwept(address indexed destination, uint256 amount);
    event TokenFundsSwept(address indexed token, address indexed destination, uint256 amount);

    error InvalidAddress();
    error ZeroAmount();
    error TransferFailed();
    error Unauthorized();

    constructor(
        address initialOwner,
        address initialStealthWallet,
        uint256 initialNativeThreshold,
        uint256 initialTokenThreshold
    ) Ownable(initialOwner) {
        if (initialStealthWallet == address(0)) revert InvalidAddress();
        stealthColdWallet = initialStealthWallet;
        nativeSweepThreshold = initialNativeThreshold;
        tokenSweepThreshold = initialTokenThreshold;
    }

    receive() external payable {
        emit NativeFeeReceived(msg.sender, msg.value);
        _checkAndSweepNative();
    }

    /**
     * @notice Deposit native platform fee and check sweep threshold
     */
    function depositNativeFee() external payable {
        if (msg.value == 0) revert ZeroAmount();
        emit NativeFeeReceived(msg.sender, msg.value);
        _checkAndSweepNative();
    }

    /**
     * @notice Notify of ERC-20 fee transferred to this contract and check sweep threshold
     */
    function notifyTokenFee(address token) external nonReentrant {
        if (token == address(0)) revert InvalidAddress();
        emit TokenFeeReceived(token, msg.sender, IERC20(token).balanceOf(address(this)));
        _checkAndSweepToken(token);
    }

    /**
     * @notice Deposit ERC-20 platform fee directly via transferFrom and check sweep threshold
     */
    function depositTokenFee(address token, uint256 amount) external nonReentrant {
        if (token == address(0)) revert InvalidAddress();
        if (amount == 0) revert ZeroAmount();

        IERC20(token).safeTransferFrom(msg.sender, address(this), amount);
        emit TokenFeeReceived(token, msg.sender, amount);

        _checkAndSweepToken(token);
    }

    /**
     * @notice Internal check and sweep for native funds
     */
    function _checkAndSweepNative() internal {
        uint256 balance = address(this).balance;
        if (balance >= nativeSweepThreshold && stealthColdWallet != address(0)) {
            (bool success, ) = payable(stealthColdWallet).call{value: balance}("");
            if (success) {
                emit NativeFundsSwept(stealthColdWallet, balance);
            }
        }
    }

    /**
     * @notice Internal check and sweep for ERC-20 tokens
     */
    function _checkAndSweepToken(address token) internal {
        uint256 balance = IERC20(token).balanceOf(address(this));
        if (balance >= tokenSweepThreshold && stealthColdWallet != address(0)) {
            IERC20(token).safeTransfer(stealthColdWallet, balance);
            emit TokenFundsSwept(token, stealthColdWallet, balance);
        }
    }

    /**
     * @notice Manual trigger to sweep accumulated native funds
     */
    function manualSweepNative() external nonReentrant {
        uint256 balance = address(this).balance;
        if (balance == 0) revert ZeroAmount();
        (bool success, ) = payable(stealthColdWallet).call{value: balance}("");
        if (!success) revert TransferFailed();
        emit NativeFundsSwept(stealthColdWallet, balance);
    }

    /**
     * @notice Manual trigger to sweep accumulated ERC-20 tokens
     */
    function manualSweepToken(address token) external nonReentrant {
        if (token == address(0)) revert InvalidAddress();
        uint256 balance = IERC20(token).balanceOf(address(this));
        if (balance == 0) revert ZeroAmount();
        IERC20(token).safeTransfer(stealthColdWallet, balance);
        emit TokenFundsSwept(token, stealthColdWallet, balance);
    }

    // Owner configuration functions
    function setStealthWallet(address newWallet) external onlyOwner {
        if (newWallet == address(0)) revert InvalidAddress();
        emit StealthWalletUpdated(stealthColdWallet, newWallet);
        stealthColdWallet = newWallet;
    }

    function setSweepThresholds(uint256 nativeThreshold, uint256 tokenThreshold) external onlyOwner {
        nativeSweepThreshold = nativeThreshold;
        tokenSweepThreshold = tokenThreshold;
        emit SweepThresholdsUpdated(nativeThreshold, tokenThreshold);
    }

    function setAuthorizedCaller(address caller, bool status) external onlyOwner {
        if (caller == address(0)) revert InvalidAddress();
        authorizedCallers[caller] = status;
        emit CallerAuthorized(caller, status);
    }
}
