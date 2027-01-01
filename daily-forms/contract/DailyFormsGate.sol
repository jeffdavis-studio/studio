// SPDX-License-Identifier: MIT
// Daily Forms gate. NOT DEPLOYED. This one address goes on the allowlist of the shared Art Blocks minter in place
// of plain wallets, and puts two rules on the chain itself:
//   R1  token N is never minted before day N begins (day N begins at start + N days);
//   R2  every token goes to `recipient`.
// Only the three `callers` may ask for a mint. `recipient` (the artist) may replace the callers and nothing else.
// It holds no ETH, has no upgrade path, and makes one outside call: minter.purchaseTo(recipient, ...).
// The way out if this contract ever blocks minting: the artist sets the minter's allowlist root back to plain
// wallets (minter.updateMerkleRoot), one call, and this contract is out of the path.
pragma solidity ^0.8.20;

interface IMinter {
    function purchaseTo(address to, uint256 projectId, address coreContract, bytes32[] calldata proof) external payable returns (uint256);
}

interface ICore {
    function projectStateData(uint256 projectId) external view returns (uint256 invocations, uint256, bool, bool, uint256, bool);
}

contract DailyFormsGate {
    address public immutable core;
    address public immutable minter;
    uint256 public immutable projectId;
    address public immutable recipient;
    uint256 public immutable start; // unix time the first day begins
    address[3] public callers;

    event CallersSet(address[3] callers);

    error NotACaller();
    error NotStarted();
    error NothingDue(); // the count is not behind the calendar
    error NotRecipient();

    constructor(address core_, address minter_, uint256 projectId_, address recipient_, uint256 start_, address[3] memory callers_) {
        core = core_;
        minter = minter_;
        projectId = projectId_;
        recipient = recipient_;
        start = start_;
        callers = callers_;
        emit CallersSet(callers_);
    }

    /// Mints the next token to `recipient` if, and only if, the project's count is behind the calendar.
    function mint() external returns (uint256 tokenId) {
        if (msg.sender != callers[0] && msg.sender != callers[1] && msg.sender != callers[2]) revert NotACaller();
        if (block.timestamp < start) revert NotStarted();
        (uint256 count,,,,,) = ICore(core).projectStateData(projectId);
        if (count >= (block.timestamp - start) / 1 days + 1) revert NothingDue();
        tokenId = IMinter(minter).purchaseTo(recipient, projectId, core, new bytes32[](0));
    }

    /// The artist replaces the three callers (for example to retire a leaked timer key). Nothing else can change.
    function setCallers(address[3] calldata callers_) external {
        if (msg.sender != recipient) revert NotRecipient();
        callers = callers_;
        emit CallersSet(callers_);
    }
}
