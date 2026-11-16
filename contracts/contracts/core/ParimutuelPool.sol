// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import "@openzeppelin/contracts/access/Ownable2Step.sol";
import "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";

interface IStealthTreasury {
    function depositNativeFee() external payable;
    function notifyTokenFee(address token) external;
}

/**
 * @title ParimutuelPool
 * @notice Trustless, non-custodial parimutuel betting pool for sports and cricket matches (Option A vs Option B).
 * @dev The platform never acts as the bookmaker; winning bettors split the losing pool proportionally.
 *      Zero bankroll risk for the house.
 */
contract ParimutuelPool is Ownable2Step, ReentrancyGuard {
    using SafeERC20 for IERC20;

    enum MatchStatus {
        Open,       // Accepting bets
        Locked,     // Match in progress; bets closed
        Resolved,   // Winner declared; payouts claimable
        Cancelled   // Match abandoned (e.g. rain washout); 100% refunds claimable
    }

    struct Match {
        uint256 id;
        string title;           // e.g. "India vs Australia - 2nd T20"
        string optionAName;     // e.g. "India"
        string optionBName;     // e.g. "Australia"
        address token;          // address(0) for native ETH/BNB/POL, or ERC-20 address
        uint256 lockTimestamp;  // Timestamp after which no bets are accepted
        uint256 totalPoolA;     // Sum of bets on Option A
        uint256 totalPoolB;     // Sum of bets on Option B
        MatchStatus status;
        uint8 winningOption;    // 0 for Option A, 1 for Option B
        uint256 settledAt;
    }

    /// @notice Platform fee in basis points (default: 500 bps = 5.0%)
    uint256 public platformFeeBps = 500;
    uint256 public constant MAX_FEE_BPS = 1000; // Hard-capped at 10%

    /// @notice Reference to the stealth treasury
    address public stealthTreasury;

    /// @notice Incremental match ID counter
    uint256 public nextMatchId = 1;

    /// @notice Mapping of matchId to Match details
    mapping(uint256 => Match) public matches;

    /// @notice Mapping: matchId => user address => option (0 or 1) => bet amount
    mapping(uint256 => mapping(address => mapping(uint8 => uint256))) public userBets;

    /// @notice Mapping: matchId => user address => whether winnings/refunds were claimed
    mapping(uint256 => mapping(address => bool)) public hasClaimed;

    // Events
    event MatchCreated(
        uint256 indexed matchId,
        string title,
        string optionAName,
        string optionBName,
        address token,
        uint256 lockTimestamp
    );
    event BetPlaced(
        uint256 indexed matchId,
        address indexed bettor,
        uint8 option,
        uint256 amount
    );
    event MatchLocked(uint256 indexed matchId);
    event MatchResolved(uint256 indexed matchId, uint8 winningOption, uint256 platformFee);
    event MatchCancelled(uint256 indexed matchId);
    event WinningsClaimed(uint256 indexed matchId, address indexed bettor, uint256 payout);
    event RefundClaimed(uint256 indexed matchId, address indexed bettor, uint256 refundAmount);
    event PlatformFeeUpdated(uint256 oldFee, uint256 newFee);
    event TreasuryUpdated(address oldTreasury, address newTreasury);

    error InvalidParameters();
    error MatchNotOpen();
    error MatchLockedError();
    error MatchNotResolved();
    error MatchNotCancelled();
    error AlreadyClaimed();
    error NoBetFound();
    error TransferFailed();

    constructor(
        address initialOwner,
        address initialTreasury,
        uint256 initialFeeBps
    ) Ownable(initialOwner) {
        if (initialTreasury == address(0)) revert InvalidParameters();
        if (initialFeeBps > MAX_FEE_BPS) revert InvalidParameters();
        stealthTreasury = initialTreasury;
        platformFeeBps = initialFeeBps;
    }

    /**
     * @notice Admin schedules a new match/event pool.
     */
    function createMatch(
        string calldata title,
        string calldata optionAName,
        string calldata optionBName,
        address token,
        uint256 lockTimestamp
    ) external onlyOwner returns (uint256 matchId) {
        if (lockTimestamp <= block.timestamp) revert InvalidParameters();

        matchId = nextMatchId++;
        matches[matchId] = Match({
            id: matchId,
            title: title,
            optionAName: optionAName,
            optionBName: optionBName,
            token: token,
            lockTimestamp: lockTimestamp,
            totalPoolA: 0,
            totalPoolB: 0,
            status: MatchStatus.Open,
            winningOption: 0,
            settledAt: 0
        });

        emit MatchCreated(matchId, title, optionAName, optionBName, token, lockTimestamp);
    }

    /**
     * @notice Place a bet on Option A (0) or Option B (1).
     */
    function placeBet(uint256 matchId, uint8 option, uint256 amount) external payable nonReentrant {
        Match storage matchData = matches[matchId];
        if (matchData.status != MatchStatus.Open) revert MatchNotOpen();
        if (block.timestamp >= matchData.lockTimestamp) revert MatchLockedError();
        if (option > 1) revert InvalidParameters();
        if (amount == 0) revert InvalidParameters();

        if (matchData.token == address(0)) {
            if (msg.value != amount) revert InvalidParameters();
        } else {
            if (msg.value != 0) revert InvalidParameters();
            IERC20(matchData.token).safeTransferFrom(msg.sender, address(this), amount);
        }

        userBets[matchId][msg.sender][option] += amount;

        if (option == 0) {
            matchData.totalPoolA += amount;
        } else {
            matchData.totalPoolB += amount;
        }

        emit BetPlaced(matchId, msg.sender, option, amount);
    }

    /**
     * @notice Lock match pool manually or verify lock status when match begins.
     */
    function lockMatch(uint256 matchId) external {
        Match storage matchData = matches[matchId];
        if (matchData.status != MatchStatus.Open) revert MatchNotOpen();
        if (block.timestamp < matchData.lockTimestamp && msg.sender != owner()) revert MatchNotOpen();

        matchData.status = MatchStatus.Locked;
        emit MatchLocked(matchId);
    }

    /**
     * @notice Resolve match once official result is in. Deducts platform fee and sets winning side.
     */
    function resolveMatch(uint256 matchId, uint8 winningOption) external onlyOwner nonReentrant {
        Match storage matchData = matches[matchId];
        if (matchData.status != MatchStatus.Open && matchData.status != MatchStatus.Locked) revert MatchNotOpen();
        if (winningOption > 1) revert InvalidParameters();

        matchData.status = MatchStatus.Resolved;
        matchData.winningOption = winningOption;
        matchData.settledAt = block.timestamp;

        uint256 totalPool = matchData.totalPoolA + matchData.totalPoolB;
        uint256 platformFee = 0;

        // If both sides have bets, collect platform fee and route to StealthTreasury
        if (matchData.totalPoolA > 0 && matchData.totalPoolB > 0) {
            uint256 losingPool = (winningOption == 0) ? matchData.totalPoolB : matchData.totalPoolA;
            uint256 rawFee = (totalPool * platformFeeBps) / 10000;
            // Cap fee at losingPool so winningPool is never cannibalized (winners always receive >= principal)
            platformFee = rawFee > losingPool ? losingPool : rawFee;

            if (platformFee > 0 && stealthTreasury != address(0)) {
                if (matchData.token == address(0)) {
                    IStealthTreasury(stealthTreasury).depositNativeFee{value: platformFee}();
                } else {
                    IERC20(matchData.token).safeTransfer(stealthTreasury, platformFee);
                    IStealthTreasury(stealthTreasury).notifyTokenFee(matchData.token);
                }
            }
        }

        emit MatchResolved(matchId, winningOption, platformFee);
    }

    /**
     * @notice Cancel match in case of abandonment/washout. Allows 100% refund for all bettors.
     */
    function cancelMatch(uint256 matchId) external onlyOwner {
        Match storage matchData = matches[matchId];
        if (matchData.status == MatchStatus.Resolved) revert InvalidParameters();

        matchData.status = MatchStatus.Cancelled;
        emit MatchCancelled(matchId);
    }

    /**
     * @notice Winners claim their proportional share of the pot.
     * @dev Uses scaled precision (1e18) to calculate exact fair payout.
     */
    function claimWinnings(uint256 matchId) external nonReentrant returns (uint256 payout) {
        Match storage matchData = matches[matchId];
        if (matchData.status != MatchStatus.Resolved) revert MatchNotResolved();
        if (hasClaimed[matchId][msg.sender]) revert AlreadyClaimed();

        uint8 winner = matchData.winningOption;
        uint256 userBet = userBets[matchId][msg.sender][winner];
        if (userBet == 0) revert NoBetFound();

        hasClaimed[matchId][msg.sender] = true;

        uint256 winningPool = (winner == 0) ? matchData.totalPoolA : matchData.totalPoolB;
        uint256 losingPool = (winner == 0) ? matchData.totalPoolB : matchData.totalPoolA;

        // If one side had 0 bets, user gets their exact bet back
        if (losingPool == 0) {
            payout = userBet;
        } else {
            uint256 totalPool = winningPool + losingPool;
            uint256 rawFee = (totalPool * platformFeeBps) / 10000;
            // Cap fee at losingPool so winningPool is never cannibalized
            uint256 platformFee = rawFee > losingPool ? losingPool : rawFee;
            uint256 netPool = totalPool - platformFee;
            payout = (userBet * netPool) / winningPool;
        }

        if (matchData.token == address(0)) {
            (bool success, ) = payable(msg.sender).call{value: payout}("");
            if (!success) revert TransferFailed();
        } else {
            IERC20(matchData.token).safeTransfer(msg.sender, payout);
        }

        emit WinningsClaimed(matchId, msg.sender, payout);
    }

    /**
     * @notice Claim a 100% refund if a match was cancelled or rained out.
     */
    function claimRefund(uint256 matchId) external nonReentrant returns (uint256 refundAmount) {
        Match storage matchData = matches[matchId];
        if (matchData.status != MatchStatus.Cancelled) revert MatchNotCancelled();
        if (hasClaimed[matchId][msg.sender]) revert AlreadyClaimed();

        uint256 betA = userBets[matchId][msg.sender][0];
        uint256 betB = userBets[matchId][msg.sender][1];
        refundAmount = betA + betB;
        if (refundAmount == 0) revert NoBetFound();

        hasClaimed[matchId][msg.sender] = true;

        if (matchData.token == address(0)) {
            (bool success, ) = payable(msg.sender).call{value: refundAmount}("");
            if (!success) revert TransferFailed();
        } else {
            IERC20(matchData.token).safeTransfer(msg.sender, refundAmount);
        }

        emit RefundClaimed(matchId, msg.sender, refundAmount);
    }

    // Owner configurations
    function setPlatformFeeBps(uint256 newFeeBps) external onlyOwner {
        if (newFeeBps > MAX_FEE_BPS) revert InvalidParameters();
        emit PlatformFeeUpdated(platformFeeBps, newFeeBps);
        platformFeeBps = newFeeBps;
    }

    function setStealthTreasury(address newTreasury) external onlyOwner {
        if (newTreasury == address(0)) revert InvalidParameters();
        emit TreasuryUpdated(stealthTreasury, newTreasury);
        stealthTreasury = newTreasury;
    }
}
