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
 * @title P2P1v1Escrow
 * @notice Trustless, non-custodial 1-on-1 duel escrow for games like CoinFlip, Dice Duels, and 30s Up/Down.
 * @dev Employs salted commit-reveal with timeout slashing to prevent frontrunning and ragequits.
 *      Zero bankroll risk for the platform — payouts are strictly funded by the opposing player.
 */
contract P2P1v1Escrow is Ownable2Step, ReentrancyGuard {
    using SafeERC20 for IERC20;

    enum DuelStatus {
        Created,
        Joined,
        Settled,
        Cancelled,
        TimeoutClaimed
    }

    enum GameType {
        CoinFlip,
        DiceDuel,
        CryptoUpDown,
        TargetCrash
    }

    struct Duel {
        uint256 id;
        address creator;         // Player A
        address challenger;      // Player B
        address token;           // address(0) for native ETH/BNB/POL, or ERC-20 address
        uint256 wagerAmount;     // Stake per player
        GameType gameType;
        uint8 creatorChoice;     // 0 for Option A (e.g. Heads/Bull), 1 for Option B (e.g. Tails/Bear)
        bytes32 commitmentHash;  // keccak256(abi.encodePacked(secretSeed, salt))
        uint256 clientSeed;      // Submitted by Player B upon joining
        uint256 joinedAt;        // Timestamp when Player B joined
        DuelStatus status;
        address winner;
    }

    /// @notice Platform fee in basis points (500 bps = 5.0%)
    uint256 public platformFeeBps = 500;
    uint256 public constant MAX_FEE_BPS = 1000; // Hard-capped at 10%

    /// @notice Timeout duration for Player A to reveal before Player B can claim the pot (default: 5 minutes)
    uint256 public revealTimeout = 5 minutes;

    /// @notice Reference to the stealth treasury contract
    address public stealthTreasury;

    /// @notice Incremental duel counter
    uint256 public nextDuelId = 1;

    /// @notice Mapping of duel ID to Duel data
    mapping(uint256 => Duel) public duels;

    // Events
    event DuelCreated(
        uint256 indexed duelId,
        address indexed creator,
        address token,
        uint256 wagerAmount,
        GameType gameType,
        uint8 creatorChoice,
        bytes32 commitmentHash
    );
    event DuelJoined(uint256 indexed duelId, address indexed challenger, uint256 clientSeed);
    event DuelSettled(
        uint256 indexed duelId,
        address indexed winner,
        uint256 winnerPayout,
        uint256 platformFee,
        uint8 winningOutcome
    );
    event DuelCancelled(uint256 indexed duelId, address indexed creator);
    event TimeoutClaimed(uint256 indexed duelId, address indexed challenger, uint256 payout);
    event PlatformFeeUpdated(uint256 oldFee, uint256 newFee);
    event TreasuryUpdated(address oldTreasury, address newTreasury);
    event RevealTimeoutUpdated(uint256 oldTimeout, uint256 newTimeout);

    error InvalidParameters();
    error InvalidDuelState();
    error Unauthorized();
    error IncorrectValue();
    error TimeoutNotReached();
    error HashMismatch();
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
     * @notice Player A creates a duel by committing a hashed seed and depositing their wager.
     * @param token Address of ERC-20 token or address(0) for native currency
     * @param wager Amount each player must stake
     * @param gameType Category of duel (CoinFlip, DiceDuel, etc.)
     * @param choice 0 (Option A) or 1 (Option B)
     * @param commitment keccak256(abi.encodePacked(secretSeed, salt))
     */
    function createDuel(
        address token,
        uint256 wager,
        GameType gameType,
        uint8 choice,
        bytes32 commitment
    ) external payable nonReentrant returns (uint256 duelId) {
        if (wager == 0 || commitment == bytes32(0) || choice > 1) revert InvalidParameters();

        if (token == address(0)) {
            if (msg.value != wager) revert IncorrectValue();
        } else {
            if (msg.value != 0) revert IncorrectValue();
            IERC20(token).safeTransferFrom(msg.sender, address(this), wager);
        }

        duelId = nextDuelId++;
        duels[duelId] = Duel({
            id: duelId,
            creator: msg.sender,
            challenger: address(0),
            token: token,
            wagerAmount: wager,
            gameType: gameType,
            creatorChoice: choice,
            commitmentHash: commitment,
            clientSeed: 0,
            joinedAt: 0,
            status: DuelStatus.Created,
            winner: address(0)
        });

        emit DuelCreated(duelId, msg.sender, token, wager, gameType, choice, commitment);
    }

    /**
     * @notice Player B joins an open duel by matching the wager and submitting their client seed.
     */
    function joinDuel(uint256 duelId, uint256 clientSeed) external payable nonReentrant {
        Duel storage duel = duels[duelId];
        if (duel.status != DuelStatus.Created) revert InvalidDuelState();
        if (duel.creator == msg.sender) revert Unauthorized();
        if (clientSeed == 0) revert InvalidParameters();

        if (duel.token == address(0)) {
            if (msg.value != duel.wagerAmount) revert IncorrectValue();
        } else {
            if (msg.value != 0) revert IncorrectValue();
            IERC20(duel.token).safeTransferFrom(msg.sender, address(this), duel.wagerAmount);
        }

        duel.challenger = msg.sender;
        duel.clientSeed = clientSeed;
        duel.joinedAt = block.timestamp;
        duel.status = DuelStatus.Joined;

        emit DuelJoined(duelId, msg.sender, clientSeed);
    }

    /**
     * @notice Player A reveals their secret seed to settle the outcome.
     * @dev Outcome is calculated as keccak256(secretSeed, clientSeed, duelId) % 2.
     *      0 matches creatorChoice 0; 1 matches creatorChoice 1.
     */
    function revealAndSettle(
        uint256 duelId,
        uint256 secretSeed,
        bytes32 salt
    ) external nonReentrant {
        Duel storage duel = duels[duelId];
        if (duel.status != DuelStatus.Joined) revert InvalidDuelState();
        if (msg.sender != duel.creator) revert Unauthorized();

        // Verify commitment
        bytes32 computedHash = keccak256(abi.encodePacked(secretSeed, salt));
        if (computedHash != duel.commitmentHash) revert HashMismatch();

        duel.status = DuelStatus.Settled;

        // Compute provably fair outcome
        uint8 outcome = uint8(
            uint256(keccak256(abi.encodePacked(secretSeed, duel.clientSeed, duelId))) % 2
        );

        address winner = (outcome == duel.creatorChoice) ? duel.creator : duel.challenger;
        duel.winner = winner;

        uint256 totalPot = duel.wagerAmount * 2;
        uint256 platformFee = (totalPot * platformFeeBps) / 10000;
        uint256 winnerPayout = totalPot - platformFee;

        // Transfer fee to StealthTreasury
        if (duel.token == address(0)) {
            if (platformFee > 0 && stealthTreasury != address(0)) {
                IStealthTreasury(stealthTreasury).depositNativeFee{value: platformFee}();
            }
            (bool success, ) = payable(winner).call{value: winnerPayout}("");
            if (!success) revert TransferFailed();
        } else {
            if (platformFee > 0 && stealthTreasury != address(0)) {
                IERC20(duel.token).safeTransfer(stealthTreasury, platformFee);
                IStealthTreasury(stealthTreasury).notifyTokenFee(duel.token);
            }
            IERC20(duel.token).safeTransfer(winner, winnerPayout);
        }

        emit DuelSettled(duelId, winner, winnerPayout, platformFee, outcome);
    }

    /**
     * @notice Anti-Ragequit: If Player A refuses to reveal within revealTimeout, Player B claims the pot.
     */
    function claimTimeout(uint256 duelId) external nonReentrant {
        Duel storage duel = duels[duelId];
        if (duel.status != DuelStatus.Joined) revert InvalidDuelState();
        if (msg.sender != duel.challenger) revert Unauthorized();
        if (block.timestamp < duel.joinedAt + revealTimeout) revert TimeoutNotReached();

        duel.status = DuelStatus.TimeoutClaimed;
        duel.winner = duel.challenger;

        uint256 totalPot = duel.wagerAmount * 2;
        uint256 platformFee = (totalPot * platformFeeBps) / 10000;
        uint256 winnerPayout = totalPot - platformFee;

        if (duel.token == address(0)) {
            if (platformFee > 0 && stealthTreasury != address(0)) {
                IStealthTreasury(stealthTreasury).depositNativeFee{value: platformFee}();
            }
            (bool success, ) = payable(duel.challenger).call{value: winnerPayout}("");
            if (!success) revert TransferFailed();
        } else {
            if (platformFee > 0 && stealthTreasury != address(0)) {
                IERC20(duel.token).safeTransfer(stealthTreasury, platformFee);
                IStealthTreasury(stealthTreasury).notifyTokenFee(duel.token);
            }
            IERC20(duel.token).safeTransfer(duel.challenger, winnerPayout);
        }

        emit TimeoutClaimed(duelId, duel.challenger, winnerPayout);
    }

    /**
     * @notice Player A can cancel an unjoined duel at any time and receive a 100% refund.
     */
    function cancelDuel(uint256 duelId) external nonReentrant {
        Duel storage duel = duels[duelId];
        if (duel.status != DuelStatus.Created) revert InvalidDuelState();
        if (msg.sender != duel.creator) revert Unauthorized();

        duel.status = DuelStatus.Cancelled;

        if (duel.token == address(0)) {
            (bool success, ) = payable(duel.creator).call{value: duel.wagerAmount}("");
            if (!success) revert TransferFailed();
        } else {
            IERC20(duel.token).safeTransfer(duel.creator, duel.wagerAmount);
        }

        emit DuelCancelled(duelId, duel.creator);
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

    function setRevealTimeout(uint256 newTimeout) external onlyOwner {
        if (newTimeout < 1 minutes || newTimeout > 1 days) revert InvalidParameters();
        emit RevealTimeoutUpdated(revealTimeout, newTimeout);
        revealTimeout = newTimeout;
    }
}
