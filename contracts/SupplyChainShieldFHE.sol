// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/* Import encrypted types */
import { FHE, euint32, euint64, externalEuint32, externalEuint64 } from "@fhevm/solidity/lib/FHE.sol";
/* Import ZAMA config */
import { ZamaEthereumConfig } from "@fhevm/solidity/config/ZamaConfig.sol";

contract SupplyChainShieldFHE is ZamaEthereumConfig {

    /* Container for encrypted operational metrics */
    struct EncryptedRecord {
        string entityName;             
        euint64 encryptedMetric;       
        uint256 publicIndexA;          
        uint256 publicIndexB;          
        string note;                   
        address submitter;             
        uint256 createdAt;             
        uint64 revealedMetric;         
        bool isRevealed;               
        euint32 weightFactor;          
        euint32 thresholdLimit;        
    }

    /* Mapping of encrypted records */
    mapping(bytes32 => EncryptedRecord) private records;

    /* Tracking keys */
    bytes32[] private recordKeys;

    /* Events for lifecycle */
    event RecordCreated(bytes32 indexed recordId, address indexed submitter);
    event RecordRevealed(bytes32 indexed recordId, uint64 clearValue);

    constructor() ZamaEthereumConfig() {}

    /* Create encrypted record */
    function createRecord(
        bytes32 recordId,
        string calldata entityName,
        externalEuint64 encryptedMetric,
        bytes calldata metricProof,
        uint256 publicIndexA,
        uint256 publicIndexB,
        string calldata note,
        externalEuint32 weightFactor,
        bytes calldata weightProof,
        externalEuint32 thresholdLimit,
        bytes calldata thresholdProof
    ) external {
        require(records[recordId].createdAt == 0, "Already exists");

        /* Encrypted validation */
        euint64 metricCipher = FHE.fromExternal(encryptedMetric, metricProof);
        require(FHE.isInitialized(metricCipher), "Invalid metric");

        euint32 weightCipher = FHE.fromExternal(weightFactor, weightProof);
        require(FHE.isInitialized(weightCipher), "Invalid weight");

        euint32 thresholdCipher = FHE.fromExternal(thresholdLimit, thresholdProof);
        require(FHE.isInitialized(thresholdCipher), "Invalid threshold");

        /* Store record */
        records[recordId] = EncryptedRecord({
            entityName: entityName,
            encryptedMetric: metricCipher,
            publicIndexA: publicIndexA,
            publicIndexB: publicIndexB,
            note: note,
            submitter: msg.sender,
            createdAt: block.timestamp,
            revealedMetric: 0,
            isRevealed: false,
            weightFactor: weightCipher,
            thresholdLimit: thresholdCipher
        });

        /* Allow internal compute */
        FHE.allowThis(metricCipher);
        FHE.allowThis(weightCipher);
        FHE.allowThis(thresholdCipher);

        /* Mark metric as publicly decryptable later */
        FHE.makePubliclyDecryptable(metricCipher);

        recordKeys.push(recordId);

        emit RecordCreated(recordId, msg.sender);
    }

    /* Reveal encrypted metric after signature proof */
    function revealMetric(
        bytes32 recordId,
        bytes calldata encodedClearValue,
        bytes calldata revealProof
    ) external {
        require(records[recordId].createdAt != 0, "Not found");
        require(!records[recordId].isRevealed, "Already revealed");

        /* Construct ciphertext array */
        bytes32;
        list[0] = FHE.toBytes32(records[recordId].encryptedMetric);

        /* Verify proof */
        FHE.checkSignatures(list, encodedClearValue, revealProof);

        /* Decode clear number */
        uint64 value = abi.decode(encodedClearValue, (uint64));

        /* Store reveal */
        records[recordId].revealedMetric = value;
        records[recordId].isRevealed = true;

        emit RecordRevealed(recordId, value);
    }

    /* Run encrypted supply-chain risk factor */
    function computeEncryptedRisk(bytes32 recordId)
        external
        view
        returns (euint64)
    {
        require(records[recordId].createdAt != 0, "Not found");

        EncryptedRecord storage r = records[recordId];

        /* Perform encrypted multiply */
        euint64 weightedMetric = FHE.mul(r.encryptedMetric, FHE.upgrade(r.weightFactor));

        /* Convert threshold */
        euint64 threshold64 = FHE.upgrade(r.thresholdLimit);

        /* Encrypted comparison */
        euint64 riskValue = FHE.sub(weightedMetric, threshold64);

        return riskValue;
    }

    /* Retrieve encrypted metric */
    function getEncryptedMetric(bytes32 recordId) external view returns (euint64) {
        require(records[recordId].createdAt != 0, "Not found");
        return records[recordId].encryptedMetric;
    }

    /* Retrieve encrypted factors */
    function getEncryptedFactors(bytes32 recordId)
        external
        view
        returns (euint32 weight, euint32 limit)
    {
        require(records[recordId].createdAt != 0, "Not found");
        return (records[recordId].weightFactor, records[recordId].thresholdLimit);
    }

    /* Public view for metadata */
    function getRecordMeta(bytes32 recordId)
        external
        view
        returns (
            string memory entityName,
            uint256 publicIndexA,
            uint256 publicIndexB,
            string memory note,
            address submitter,
            uint256 createdAt,
            bool isRevealed,
            uint64 revealedMetric
        )
    {
        require(records[recordId].createdAt != 0, "Not found");
        EncryptedRecord storage r = records[recordId];

        return (
            r.entityName,
            r.publicIndexA,
            r.publicIndexB,
            r.note,
            r.submitter,
            r.createdAt,
            r.isRevealed,
            r.revealedMetric
        );
    }

    /* List all record IDs */
    function listRecordIds() external view returns (bytes32[] memory) {
        return recordKeys;
    }

    /* Internal encrypted update */
    function updateEncryptedMetric(
        bytes32 recordId,
        externalEuint64 newEncryptedMetric,
        bytes calldata inputProof
    ) external {
        require(records[recordId].submitter == msg.sender, "Not allowed");

        euint64 cipher = FHE.fromExternal(newEncryptedMetric, inputProof);
        require(FHE.isInitialized(cipher), "Invalid");

        records[recordId].encryptedMetric = cipher;

        FHE.allowThis(cipher);
        FHE.makePubliclyDecryptable(cipher);
    }

    /* Internal encrypted adjustment */
    function adjustFactors(
        bytes32 recordId,
        externalEuint32 newWeight,
        bytes calldata weightProof,
        externalEuint32 newLimit,
        bytes calldata limitProof
    ) external {
        require(records[recordId].submitter == msg.sender, "Not allowed");

        euint32 weightCipher = FHE.fromExternal(newWeight, weightProof);
        euint32 limitCipher = FHE.fromExternal(newLimit, limitProof);

        require(FHE.isInitialized(weightCipher), "Invalid weight");
        require(FHE.isInitialized(limitCipher), "Invalid limit");

        records[recordId].weightFactor = weightCipher;
        records[recordId].thresholdLimit = limitCipher;

        FHE.allowThis(weightCipher);
        FHE.allowThis(limitCipher);
    }

    /* Boolean check */
    function isOperational() public pure returns (bool) {
        return true;
    }
}
