import { ConnectButton } from '@rainbow-me/rainbowkit';
import '@rainbow-me/rainbowkit/styles.css';
import React, { useEffect, useState } from "react";
import { getContractReadOnly, getContractWithSigner } from "./components/useContract";
import "./App.css";
import { useAccount } from 'wagmi';
import { useFhevm, useEncrypt, useDecrypt } from '../fhevm-sdk/src';

interface SupplyChainData {
  id: string;
  name: string;
  description: string;
  publicValue1: number;
  publicValue2: number;
  creator: string;
  timestamp: number;
  isVerified: boolean;
  decryptedValue: number;
  encryptedValueHandle?: string;
}

interface Statistics {
  totalItems: number;
  verifiedItems: number;
  averagePublic1: number;
  averagePublic2: number;
  recentItems: number;
}

const App: React.FC = () => {
  const { address, isConnected } = useAccount();
  const [loading, setLoading] = useState(true);
  const [supplyData, setSupplyData] = useState<SupplyChainData[]>([]);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [creatingData, setCreatingData] = useState(false);
  const [transactionStatus, setTransactionStatus] = useState<{ visible: boolean; status: "pending" | "success" | "error"; message: string; }>({ 
    visible: false, 
    status: "pending", 
    message: "" 
  });
  const [newData, setNewData] = useState({ 
    name: "", 
    description: "", 
    encryptedValue: "", 
    publicValue1: "", 
    publicValue2: "" 
  });
  const [selectedData, setSelectedData] = useState<SupplyChainData | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [filterVerified, setFilterVerified] = useState(false);
  const [statistics, setStatistics] = useState<Statistics>({
    totalItems: 0,
    verifiedItems: 0,
    averagePublic1: 0,
    averagePublic2: 0,
    recentItems: 0
  });
  const [userHistory, setUserHistory] = useState<Array<{action: string, timestamp: number, dataId?: string}>>([]);
  const [notifications, setNotifications] = useState<Array<{id: number, message: string, type: string, timestamp: number}>>([]);
  const [showNotifications, setShowNotifications] = useState(false);
  const [showStatistics, setShowStatistics] = useState(true);
  const [contractAddress, setContractAddress] = useState("");

  const { status, initialize, isInitialized } = useFhevm();
  const { encrypt, isEncrypting } = useEncrypt();
  const { verifyDecryption, isDecrypting: fheIsDecrypting } = useDecrypt();

  useEffect(() => {
    const initFhevm = async () => {
      if (!isConnected) return;
      
      if (isInitialized) return;
      
      try {
        console.log('Initializing FHEVM...');
        await initialize();
        console.log('FHEVM initialized');
      } catch (error) {
        console.error('FHEVM initialization error:', error);
        setTransactionStatus({ 
          visible: true, 
          status: "error", 
          message: "FHEVM initialization failed" 
        });
        setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      }
    };

    initFhevm();
  }, [isConnected, isInitialized, initialize]);

  useEffect(() => {
    const loadDataAndContract = async () => {
      if (!isConnected) {
        setLoading(false);
        return;
      }
      
      try {
        await loadData();
        const contract = await getContractReadOnly();
        if (contract) setContractAddress(await contract.getAddress());
      } catch (error) {
        console.error('Data loading error:', error);
      } finally {
        setLoading(false);
      }
    };

    loadDataAndContract();
  }, [isConnected]);

  useEffect(() => {
    calculateStatistics();
  }, [supplyData]);

  const addToHistory = (action: string, dataId?: string) => {
    setUserHistory(prev => [{
      action,
      timestamp: Date.now(),
      dataId
    }, ...prev.slice(0, 9)]);
  };

  const addNotification = (message: string, type: string) => {
    setNotifications(prev => [{
      id: Date.now(),
      message,
      type,
      timestamp: Date.now()
    }, ...prev]);
  };

  const calculateStatistics = () => {
    const total = supplyData.length;
    const verified = supplyData.filter(item => item.isVerified).length;
    const avgPublic1 = total > 0 ? supplyData.reduce((sum, item) => sum + item.publicValue1, 0) / total : 0;
    const avgPublic2 = total > 0 ? supplyData.reduce((sum, item) => sum + item.publicValue2, 0) / total : 0;
    const oneWeekAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
    const recent = supplyData.filter(item => item.timestamp * 1000 > oneWeekAgo).length;

    setStatistics({
      totalItems: total,
      verifiedItems: verified,
      averagePublic1: Number(avgPublic1.toFixed(2)),
      averagePublic2: Number(avgPublic2.toFixed(2)),
      recentItems: recent
    });
  };

  const loadData = async () => {
    if (!isConnected) return;
    
    setIsRefreshing(true);
    try {
      const contract = await getContractReadOnly();
      if (!contract) return;
      
      const businessIds = await contract.getAllBusinessIds();
      const dataList: SupplyChainData[] = [];
      
      for (const businessId of businessIds) {
        try {
          const businessData = await contract.getBusinessData(businessId);
          dataList.push({
            id: businessId,
            name: businessData.name,
            description: businessData.description,
            publicValue1: Number(businessData.publicValue1) || 0,
            publicValue2: Number(businessData.publicValue2) || 0,
            creator: businessData.creator,
            timestamp: Number(businessData.timestamp),
            isVerified: businessData.isVerified,
            decryptedValue: Number(businessData.decryptedValue) || 0
          });
        } catch (e) {
          console.error('Error loading data:', e);
        }
      }
      
      setSupplyData(dataList);
      addToHistory("Data refreshed");
    } catch (e) {
      setTransactionStatus({ visible: true, status: "error", message: "Data load failed" });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
    } finally { 
      setIsRefreshing(false); 
    }
  };

  const createSupplyData = async () => {
    if (!isConnected || !address) { 
      setTransactionStatus({ visible: true, status: "error", message: "Connect wallet first" });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return; 
    }
    
    setCreatingData(true);
    setTransactionStatus({ visible: true, status: "pending", message: "Creating encrypted data..." });
    
    try {
      const contract = await getContractWithSigner();
      if (!contract) throw new Error("Contract not found");
      
      const encryptedValue = parseInt(newData.encryptedValue) || 0;
      const businessId = `supply-${Date.now()}`;
      
      const encryptedResult = await encrypt(contractAddress, address, encryptedValue);
      
      const tx = await contract.createBusinessData(
        businessId,
        newData.name,
        encryptedResult.encryptedData,
        encryptedResult.proof,
        parseInt(newData.publicValue1) || 0,
        parseInt(newData.publicValue2) || 0,
        newData.description
      );
      
      setTransactionStatus({ visible: true, status: "pending", message: "Waiting for confirmation..." });
      await tx.wait();
      
      setTransactionStatus({ visible: true, status: "success", message: "Data created!" });
      addNotification("New encrypted data created", "success");
      addToHistory("Data created", businessId);
      setTimeout(() => {
        setTransactionStatus({ visible: false, status: "pending", message: "" });
      }, 2000);
      
      await loadData();
      setShowCreateModal(false);
      setNewData({ name: "", description: "", encryptedValue: "", publicValue1: "", publicValue2: "" });
    } catch (e: any) {
      const errorMessage = e.message?.includes("user rejected transaction") 
        ? "Transaction rejected" 
        : "Creation failed: " + (e.message || "Unknown error");
      setTransactionStatus({ visible: true, status: "error", message: errorMessage });
      addNotification("Data creation failed", "error");
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
    } finally { 
      setCreatingData(false); 
    }
  };

  const decryptData = async (businessId: string): Promise<number | null> => {
    if (!isConnected || !address) { 
      setTransactionStatus({ visible: true, status: "error", message: "Connect wallet first" });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return null; 
    }
    
    try {
      const contractRead = await getContractReadOnly();
      if (!contractRead) return null;
      
      const businessData = await contractRead.getBusinessData(businessId);
      if (businessData.isVerified) {
        const storedValue = Number(businessData.decryptedValue) || 0;
        
        setTransactionStatus({ 
          visible: true, 
          status: "success", 
          message: "Data already verified" 
        });
        setTimeout(() => {
          setTransactionStatus({ visible: false, status: "pending", message: "" });
        }, 2000);
        
        return storedValue;
      }
      
      const contractWrite = await getContractWithSigner();
      if (!contractWrite) return null;
      
      const encryptedValueHandle = await contractRead.getEncryptedValue(businessId);
      
      const result = await verifyDecryption(
        [encryptedValueHandle],
        contractAddress,
        (abiEncodedClearValues: string, decryptionProof: string) => 
          contractWrite.verifyDecryption(businessId, abiEncodedClearValues, decryptionProof)
      );
      
      setTransactionStatus({ visible: true, status: "pending", message: "Verifying decryption..." });
      
      const clearValue = result.decryptionResult.clearValues[encryptedValueHandle];
      
      await loadData();
      addToHistory("Data decrypted", businessId);
      addNotification("Data decrypted and verified", "success");
      
      setTransactionStatus({ visible: true, status: "success", message: "Data decrypted!" });
      setTimeout(() => {
        setTransactionStatus({ visible: false, status: "pending", message: "" });
      }, 2000);
      
      return Number(clearValue);
      
    } catch (e: any) { 
      if (e.message?.includes("Data already verified")) {
        setTransactionStatus({ 
          visible: true, 
          status: "success", 
          message: "Data already verified" 
        });
        setTimeout(() => {
          setTransactionStatus({ visible: false, status: "pending", message: "" });
        }, 2000);
        
        await loadData();
        return null;
      }
      
      setTransactionStatus({ 
        visible: true, 
        status: "error", 
        message: "Decryption failed: " + (e.message || "Unknown error") 
      });
      addNotification("Decryption failed", "error");
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return null; 
    }
  };

  const callIsAvailable = async () => {
    try {
      const contract = await getContractReadOnly();
      if (!contract) return;
      
      const result = await contract.isAvailable();
      if (result) {
        setTransactionStatus({ visible: true, status: "success", message: "Contract is available" });
        addToHistory("Checked contract availability");
        addNotification("Contract available", "info");
      }
    } catch (e) {
      setTransactionStatus({ visible: true, status: "error", message: "Contract check failed" });
    } finally {
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 2000);
    }
  };

  const filteredData = supplyData.filter(item => {
    const matchesSearch = item.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
                         item.description.toLowerCase().includes(searchQuery.toLowerCase());
    const matchesFilter = !filterVerified || item.isVerified;
    return matchesSearch && matchesFilter;
  });

  if (!isConnected) {
    return (
      <div className="app-container">
        <header className="app-header">
          <div className="logo">
            <div className="logo-icon">🛡️</div>
            <h1>SupplyChainShield</h1>
          </div>
          <div className="wallet-connect-wrapper">
            <ConnectButton accountStatus="address" chainStatus="icon" showBalance={false}/>
          </div>
        </header>
        
        <div className="connection-prompt">
          <div className="connection-content">
            <div className="connection-icon">🔐</div>
            <h2>Supply Chain Encryption Platform</h2>
            <p>Connect wallet to access encrypted supply chain data with FHE protection</p>
            <div className="connection-features">
              <div className="feature">
                <span className="feature-icon">🔒</span>
                <p>FHE Encrypted Data</p>
              </div>
              <div className="feature">
                <span className="feature-icon">🔍</span>
                <p>Secure Analysis</p>
              </div>
              <div className="feature">
                <span className="feature-icon">🤝</span>
                <p>Collaborative Workflow</p>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (!isInitialized) {
    return (
      <div className="loading-screen">
        <div className="fhe-spinner"></div>
        <p>Initializing FHE System</p>
        <p>Status: {status}</p>
      </div>
    );
  }

  if (loading) return (
    <div className="loading-screen">
      <div className="fhe-spinner"></div>
      <p>Loading Supply Chain Data</p>
    </div>
  );

  return (
    <div className="app-container">
      <header className="app-header">
        <div className="logo">
          <div className="logo-icon">🛡️</div>
          <div className="logo-text">
            <h1>SupplyChainShield</h1>
            <p>FHE Encrypted Supply Chain Data</p>
          </div>
        </div>
        
        <div className="header-actions">
          <div className="notifications-container">
            <button 
              className="notification-btn"
              onClick={() => setShowNotifications(!showNotifications)}
            >
              🔔 {notifications.length > 0 && <span className="notification-badge">{notifications.length}</span>}
            </button>
            {showNotifications && (
              <div className="notifications-dropdown">
                <div className="notifications-header">
                  <h3>Notifications</h3>
                  <button onClick={() => setNotifications([])}>Clear All</button>
                </div>
                {notifications.length === 0 ? (
                  <p className="no-notifications">No notifications</p>
                ) : (
                  notifications.map(notif => (
                    <div key={notif.id} className={`notification-item ${notif.type}`}>
                      <p>{notif.message}</p>
                      <span>{new Date(notif.timestamp).toLocaleTimeString()}</span>
                    </div>
                  ))
                )}
              </div>
            )}
          </div>
          <button className="header-btn" onClick={callIsAvailable}>
            Check Status
          </button>
          <button 
            className="header-btn primary"
            onClick={() => setShowCreateModal(true)}
          >
            + Add Data
          </button>
          <div className="wallet-connect-wrapper">
            <ConnectButton accountStatus="address" chainStatus="icon" showBalance={false}/>
          </div>
        </div>
      </header>

      <div className="main-content">
        <div className="sidebar">
          <div className="sidebar-section">
            <h3>Dashboard</h3>
            <button className="sidebar-btn active">Data Hub</button>
            <button className="sidebar-btn">Analytics</button>
            <button className="sidebar-btn">Collaboration</button>
          </div>
          
          <div className="sidebar-section">
            <h3>FHE Process</h3>
            <div className="fhe-process">
              <div className="process-step">
                <div className="step-number">1</div>
                <div className="step-text">Encrypt Integer Data</div>
              </div>
              <div className="process-step">
                <div className="step-number">2</div>
                <div className="step-text">Store Encrypted</div>
              </div>
              <div className="process-step">
                <div className="step-number">3</div>
                <div className="step-text">Homomorphic Compute</div>
              </div>
              <div className="process-step">
                <div className="step-number">4</div>
                <div className="step-text">Verify Decryption</div>
              </div>
            </div>
          </div>

          <div className="sidebar-section">
            <h3>User History</h3>
            <div className="history-list">
              {userHistory.slice(0, 5).map((item, index) => (
                <div key={index} className="history-item">
                  <span className="history-action">{item.action}</span>
                  <span className="history-time">
                    {new Date(item.timestamp).toLocaleTimeString([], {hour: '2-digit', minute:'2-digit'})}
                  </span>
                </div>
              ))}
              {userHistory.length === 0 && (
                <p className="no-history">No history yet</p>
              )}
            </div>
          </div>
        </div>

        <div className="content-area">
          <div className="content-header">
            <div className="search-filter">
              <input
                type="text"
                placeholder="Search supply chain data..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="search-input"
              />
              <button 
                className={`filter-btn ${filterVerified ? 'active' : ''}`}
                onClick={() => setFilterVerified(!filterVerified)}
              >
                {filterVerified ? '✓ Verified Only' : 'All Data'}
              </button>
              <button onClick={loadData} className="refresh-btn" disabled={isRefreshing}>
                {isRefreshing ? '🔄' : '🔄'}
              </button>
            </div>
            <div className="view-controls">
              <button 
                className={`view-btn ${showStatistics ? 'active' : ''}`}
                onClick={() => setShowStatistics(!showStatistics)}
              >
                📊 Stats
              </button>
            </div>
          </div>

          {showStatistics && (
            <div className="stats-grid">
              <div className="stat-card">
                <div className="stat-icon">📦</div>
                <div className="stat-content">
                  <h3>Total Items</h3>
                  <div className="stat-value">{statistics.totalItems}</div>
                </div>
              </div>
              <div className="stat-card">
                <div className="stat-icon">✅</div>
                <div className="stat-content">
                  <h3>Verified</h3>
                  <div className="stat-value">{statistics.verifiedItems}</div>
                </div>
              </div>
              <div className="stat-card">
                <div className="stat-icon">📈</div>
                <div className="stat-content">
                  <h3>Avg Public 1</h3>
                  <div className="stat-value">{statistics.averagePublic1}</div>
                </div>
              </div>
              <div className="stat-card">
                <div className="stat-icon">📊</div>
                <div className="stat-content">
                  <h3>Avg Public 2</h3>
                  <div className="stat-value">{statistics.averagePublic2}</div>
                </div>
              </div>
            </div>
          )}

          <div className="data-list">
            {filteredData.length === 0 ? (
              <div className="empty-state">
                <div className="empty-icon">📭</div>
                <h3>No Supply Chain Data</h3>
                <p>Create your first encrypted data entry</p>
                <button 
                  className="create-btn"
                  onClick={() => setShowCreateModal(true)}
                >
                  + Create Data
                </button>
              </div>
            ) : (
              filteredData.map((item) => (
                <div 
                  key={item.id} 
                  className={`data-card ${selectedData?.id === item.id ? 'selected' : ''} ${item.isVerified ? 'verified' : ''}`}
                  onClick={() => setSelectedData(item)}
                >
                  <div className="card-header">
                    <h3>{item.name}</h3>
                    <span className={`status-badge ${item.isVerified ? 'verified' : 'pending'}`}>
                      {item.isVerified ? '✅ Verified' : '🔒 Encrypted'}
                    </span>
                  </div>
                  <p className="card-description">{item.description}</p>
                  <div className="card-meta">
                    <div className="meta-item">
                      <span>Public 1:</span>
                      <strong>{item.publicValue1}</strong>
                    </div>
                    <div className="meta-item">
                      <span>Public 2:</span>
                      <strong>{item.publicValue2}</strong>
                    </div>
                    <div className="meta-item">
                      <span>Creator:</span>
                      <span className="creator-address">{item.creator.substring(0, 6)}...{item.creator.substring(38)}</span>
                    </div>
                  </div>
                  <div className="card-footer">
                    <span className="timestamp">
                      {new Date(item.timestamp * 1000).toLocaleDateString()}
                    </span>
                    {item.isVerified && (
                      <span className="decrypted-value">
                        Decrypted: {item.decryptedValue}
                      </span>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        {selectedData && (
          <div className="detail-panel">
            <div className="detail-header">
              <h2>{selectedData.name}</h2>
              <button onClick={() => setSelectedData(null)} className="close-btn">×</button>
            </div>
            <div className="detail-content">
              <div className="detail-section">
                <h3>Description</h3>
                <p>{selectedData.description}</p>
              </div>
              
              <div className="detail-section">
                <h3>Data Details</h3>
                <div className="detail-grid">
                  <div className="detail-item">
                    <span>Public Value 1</span>
                    <div className="detail-value">{selectedData.publicValue1}</div>
                  </div>
                  <div className="detail-item">
                    <span>Public Value 2</span>
                    <div className="detail-value">{selectedData.publicValue2}</div>
                  </div>
                  <div className="detail-item">
                    <span>Creator</span>
                    <div className="detail-value address">{selectedData.creator}</div>
                  </div>
                  <div className="detail-item">
                    <span>Created</span>
                    <div className="detail-value">
                      {new Date(selectedData.timestamp * 1000).toLocaleString()}
                    </div>
                  </div>
                </div>
              </div>

              <div className="detail-section">
                <h3>FHE Encryption Status</h3>
                <div className="encryption-status">
                  <div className={`status-indicator ${selectedData.isVerified ? 'verified' : 'encrypted'}`}>
                    {selectedData.isVerified ? '✅ Verified' : '🔒 Encrypted'}
                  </div>
                  {selectedData.isVerified ? (
                    <div className="decrypted-display">
                      <span>Decrypted Value:</span>
                      <strong>{selectedData.decryptedValue}</strong>
                    </div>
                  ) : (
                    <p className="encryption-note">
                      This data is FHE encrypted. Click decrypt to verify on-chain.
                    </p>
                  )}
                </div>
              </div>

              <div className="detail-actions">
                <button 
                  className="action-btn secondary"
                  onClick={() => {
                    addToHistory("Viewed details", selectedData.id);
                  }}
                >
                  📊 View Analytics
                </button>
                <button 
                  className={`action-btn ${selectedData.isVerified ? 'verified' : 'primary'}`}
                  onClick={async () => {
                    const result = await decryptData(selectedData.id);
                    if (result !== null) {
                      setSelectedData({...selectedData, isVerified: true, decryptedValue: result});
                    }
                  }}
                  disabled={selectedData.isVerified}
                >
                  {selectedData.isVerified ? '✅ Verified' : '🔓 Decrypt & Verify'}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      {showCreateModal && (
        <div className="modal-overlay">
          <div className="create-modal">
            <div className="modal-header">
              <h2>Create Encrypted Supply Data</h2>
              <button onClick={() => setShowCreateModal(false)} className="close-modal">×</button>
            </div>
            
            <div className="modal-body">
              <div className="fhe-notice">
                <div className="notice-icon">🔐</div>
                <div>
                  <strong>FHE Encryption Notice</strong>
                  <p>Encrypted value must be an integer. Will be encrypted with Zama FHE.</p>
                </div>
              </div>
              
              <div className="form-group">
                <label>Data Name *</label>
                <input 
                  type="text" 
                  value={newData.name} 
                  onChange={(e) => setNewData({...newData, name: e.target.value})}
                  placeholder="Enter data name..."
                />
              </div>
              
              <div className="form-group">
                <label>Description *</label>
                <textarea 
                  value={newData.description} 
                  onChange={(e) => setNewData({...newData, description: e.target.value})}
                  placeholder="Enter description..."
                  rows={3}
                />
              </div>
              
              <div className="form-row">
                <div className="form-group">
                  <label>Encrypted Value (Integer) *</label>
                  <input 
                    type="number" 
                    value={newData.encryptedValue} 
                    onChange={(e) => setNewData({...newData, encryptedValue: e.target.value})}
                    placeholder="Integer value..."
                    step="1"
                  />
                  <span className="input-hint">FHE Encrypted</span>
                </div>
                
                <div className="form-group">
                  <label>Public Value 1 *</label>
                  <input 
                    type="number" 
                    value={newData.publicValue1} 
                    onChange={(e) => setNewData({...newData, publicValue1: e.target.value})}
                    placeholder="Public value..."
                  />
                  <span className="input-hint">Public Data</span>
                </div>
                
                <div className="form-group">
                  <label>Public Value 2 *</label>
                  <input 
                    type="number" 
                    value={newData.publicValue2} 
                    onChange={(e) => setNewData({...newData, publicValue2: e.target.value})}
                    placeholder="Public value..."
                  />
                  <span className="input-hint">Public Data</span>
                </div>
              </div>
            </div>
            
            <div className="modal-footer">
              <button onClick={() => setShowCreateModal(false)} className="cancel-btn">Cancel</button>
              <button 
                onClick={createSupplyData} 
                disabled={creatingData || isEncrypting || !newData.name || !newData.description || !newData.encryptedValue}
                className="submit-btn"
              >
                {creatingData || isEncrypting ? "Encrypting..." : "Create Encrypted Data"}
              </button>
            </div>
          </div>
        </div>
      )}
      
      {transactionStatus.visible && (
        <div className="transaction-modal">
          <div className="transaction-content">
            <div className={`transaction-icon ${transactionStatus.status}`}>
              {transactionStatus.status === "pending" && <div className="fhe-spinner"></div>}
              {transactionStatus.status === "success" && <div className="success-icon">✓</div>}
              {transactionStatus.status === "error" && <div className="error-icon">✗</div>}
            </div>
            <div className="transaction-message">{transactionStatus.message}</div>
          </div>
        </div>
      )}
    </div>
  );
};

export default App;