//
// === ENTIRE FILE: scripts/seed-data.js ===
//
require("dotenv/config");
const { kv } = require("@vercel/kv");
const { Alchemy, Network, Utils, AssetTransfersCategory } = require("alchemy-sdk");
const axios = require("axios");

// --- START: COLLECTION CONFIG ---
const COLLECTIONS_CONFIG = [
  {
    address: "0xe5903df9d94cbacc0b9696137316c74a2f1d8909",
    network: "ape",
    startDate: "2025-07-31",
  },
  {
    address: "0xdd467a6c8ae2b39825a452e06b4fa82f73d4253d",
    network: "eth",
    startDate: "2025-07-31",
  },
  {
    address: "0xf148438326e50ec1c703cb8fc946a6b5a7884e98",
    network: "eth",
    startDate: "2025-07-31",
  },
  {
    address: "0xe5903df9d94cbacc0b9696137316c74a2f1d8909",
    network: "eth",
    startDate: "2025-07-31",
  },
];
// --- END: COLLECTION CONFIG ---

// --- Alchemy SDK Setup ---
const ethAlchemy = new Alchemy({
  apiKey: process.env.ETH_ALCHEMY_API_KEY,
  network: Network.ETH_MAINNET,
});

const apeAlchemy = new Alchemy({
  apiKey: process.env.APE_ALCHEMY_API_KEY,
  network: Network.APE_MAINNET, 
  // Make sure 'Network.APE_MAINNET' is a valid enum in your 'alchemy-sdk' version
  // If this line fails, try: network: 'ape-mainnet'
});

// --- Utility Functions ---

async function getStartBlock(date, network) {
  const unixTimestamp = Math.floor(new Date(date).getTime() / 1000);
  const baseUrl = "https://api.etherscan.io/v2/api";
  const apiKey = process.env.ETHERSCAN_API_KEY;

  let chainid;
  if (network === "eth") chainid = "1";
  else if (network === "ape") chainid = "33139";
  else throw new Error(`Unsupported network for getStartBlock: ${network}`);

  console.log(`Fetching start block for ${network} (ChainID ${chainid}) at timestamp ${unixTimestamp}...`);
  try {
    const response = await axios.get(baseUrl, {
      params: {
        chainid, module: "block", action: "getblocknobytime",
        timestamp: unixTimestamp, closest: "before", apikey: apiKey,
      },
    });
    if (response.data.status === "1" || response.data.message === "OK") {
      console.log(`Start block found: ${response.data.result}`);
      return parseInt(response.data.result, 10);
    } else {
      throw new Error(`Etherscan API error: ${response.data.message} | ${response.data.result}`);
    }
  } catch (error) {
    console.error("Error fetching start block:", error.message);
    throw error;
  }
}

/**
 * PROCESS 1: Ethereum sales detection.
 * Tries getNFTSales first, then falls back to manual detection.
 */
async function fetchEthereumSales(collectionAddress, startBlock, alchemy) {
  // Try the easy way first - getNFTSales might be available in some SDK versions
  try {
    if (alchemy.nft && typeof alchemy.nft.getNFTSales === 'function') {
      console.log(`Attempting to fetch sales for ${collectionAddress} (ETH) using getNFTSales...`);
      let allSales = [];
      let pageKey;
      do {
        const response = await alchemy.nft.getNFTSales({
          contractAddress: collectionAddress,
          fromBlock: startBlock,
          toBlock: "latest",
          order: "asc",
          limit: 1000,
          pageKey: pageKey,
        });
        if (response.nftSales && response.nftSales.length > 0) {
          allSales.push(...response.nftSales);
        }
        pageKey = response.pageKey;
      } while (pageKey);
      
      if (allSales.length > 0) {
        console.log(`✅ Found ${allSales.length} sales using getNFTSales API.`);
        return allSales;
      }
      console.log(`⚠️  getNFTSales returned 0 results, falling back to manual detection...`);
    }
  } catch (error) {
    console.log(`⚠️  getNFTSales not available for Ethereum (${error.message}), using manual detection...`);
  }

  // Fallback to manual detection (same logic works for both networks)
  return fetchManualSales(collectionAddress, startBlock, alchemy, "eth");
}

/**
 * Manual sales detection - works for both Ethereum and ApeChain.
 * First tries getNFTSales (if available), then falls back to manual detection.
 */
async function fetchManualSales(collectionAddress, startBlock, alchemy, network) {
  // Try the easy way first - getNFTSales might work now
  try {
    if (alchemy.nft && typeof alchemy.nft.getNFTSales === 'function') {
      console.log(`Attempting to fetch sales for ${collectionAddress} (${network === 'eth' ? 'ETH' : 'ApeChain'}) using getNFTSales...`);
    let allSales = [];
    let pageKey;
    do {
      const response = await alchemy.nft.getNFTSales({
        contractAddress: collectionAddress,
        fromBlock: startBlock,
        toBlock: "latest",
        order: "asc",
        limit: 1000,
        pageKey: pageKey,
      });
      if (response.nftSales && response.nftSales.length > 0) {
        allSales.push(...response.nftSales);
      }
      pageKey = response.pageKey;
    } while (pageKey);
    
      if (allSales.length > 0) {
        console.log(`✅ Found ${allSales.length} sales using getNFTSales API.`);
        return allSales;
      }
      console.log(`⚠️  getNFTSales returned 0 results, falling back to manual detection...`);
    }
  } catch (error) {
    console.log(`⚠️  getNFTSales not supported for ${network === 'eth' ? 'Ethereum' : 'ApeChain'} (${error.message}), using manual detection...`);
  }

  // Fallback to manual detection
  console.log(`Fetching all transfers for ${collectionAddress} (${network === 'eth' ? 'ETH' : 'ApeChain'}) from block ${startBlock} using getAssetTransfers...`);
  let allSales = [];
  let pageKey;
  let allTransfers = [];

  // 1. Get ALL NFT transfers for the collection
  try {
    do {
      const response = await alchemy.core.getAssetTransfers({
        fromBlock: startBlock,
        toBlock: "latest",
        contractAddresses: [collectionAddress],
        category: [AssetTransfersCategory.ERC721, AssetTransfersCategory.ERC1155],
        withMetadata: false,
        pageKey: pageKey,
      });
      allTransfers.push(...response.transfers);
      pageKey = response.pageKey;
    } while (pageKey);
  } catch (error) {
    console.error(`Error fetching asset transfers for ${collectionAddress}:`, error);
    throw new Error(`Failed to fetch transfers: ${error.message}`);
  }

  console.log(`Found ${allTransfers.length} NFT transfers. Now checking transactions for sales...`);

  // 2. Group transfers by transaction hash (multiple NFTs can be sold in one tx)
  const transfersByTx = {};
  for (const transfer of allTransfers) {
    if (!transfersByTx[transfer.hash]) {
      transfersByTx[transfer.hash] = [];
    }
    transfersByTx[transfer.hash].push(transfer);
  }

  console.log(`Checking ${Object.keys(transfersByTx).length} unique transactions for sales...`);

  // 3. For each transaction, check for ANY payment
  let processedCount = 0;
  let salesFound = 0;
  
  for (const [txHash, nftTransfers] of Object.entries(transfersByTx)) {
    processedCount++;
    if (processedCount % 100 === 0) {
      console.log(`  Processed ${processedCount}/${Object.keys(transfersByTx).length} transactions, found ${salesFound} sales so far...`);
    }

    try {
      // Get the transaction details
      const tx = await alchemy.core.getTransaction(txHash);
      if (!tx) continue;

      // Get ALL asset transfers in this transaction (including NFT transfers)
      const allTxTransfers = await alchemy.core.getAssetTransfers({
        fromBlock: nftTransfers[0].blockNum,
        toBlock: nftTransfers[0].blockNum,
        txHash: txHash,
        category: [
          AssetTransfersCategory.ERC20,
          AssetTransfersCategory.INTERNAL,
          AssetTransfersCategory.ERC721,
          AssetTransfersCategory.ERC1155
        ],
      });

      // SIMPLE: Check if there's ANY payment in this transaction
      // If tx.value > 0 OR any ERC20/INTERNAL transfer exists, it's a sale
      let hasPayment = false;
      let paymentAmount = "0";
      let paymentSymbol = network === "eth" ? "ETH" : "APE";
      
      // Check native transaction value (most common - this is how most NFT sales work)
      if (tx.value) {
        try {
          // Check if value is non-zero (avoid parsing if possible)
          const valueStr = typeof tx.value === 'string' ? tx.value : 
                          (tx.value.toString ? tx.value.toString() : String(tx.value));
          
          if (valueStr && valueStr !== "0" && valueStr !== "0x0" && valueStr !== "0x") {
            // Try to parse - but if it fails, still count as payment if non-zero string
            try {
              const txValue = parseFloat(Utils.formatEther(valueStr));
              if (txValue > 0 && !isNaN(txValue)) {
                hasPayment = true;
                paymentAmount = txValue.toString();
                paymentSymbol = "APE";
              }
            } catch (e) {
              // If parsing fails but value string is non-zero, assume it's a payment
              // This handles edge cases where value might already be formatted
              hasPayment = true;
              paymentAmount = "1"; // Default to 1 if we can't parse
              paymentSymbol = "APE";
            }
          }
        } catch (e) {
          // Ignore
        }
      }
      
      // Also check for any token transfers (ERC20 or INTERNAL)
      if (!hasPayment) {
        for (const txfer of allTxTransfers.transfers) {
          // Skip NFT transfers
          if (txfer.category === AssetTransfersCategory.ERC721 || 
              txfer.category === AssetTransfersCategory.ERC1155) {
            continue;
          }

          // Any INTERNAL or ERC20 transfer indicates a payment
          if (txfer.category === AssetTransfersCategory.INTERNAL || 
              txfer.category === AssetTransfersCategory.ERC20) {
            if (txfer.value) {
              const valueStr = typeof txfer.value === 'string' ? txfer.value : String(txfer.value);
              if (valueStr && valueStr !== "0" && valueStr !== "0x0") {
                // Determine symbol based on network - be strict about it
                let detectedSymbol = null;
                
                if (txfer.category === AssetTransfersCategory.INTERNAL) {
                  // INTERNAL transfers are native token (APE on ApeChain, ETH on Ethereum)
                  detectedSymbol = network === "eth" ? "ETH" : "APE";
                } else {
                  // ERC20 transfers - check asset name but respect network strictly
                  const assetUpper = (txfer.asset || "").toUpperCase().trim();
                  if (network === "eth") {
                    // On Ethereum, ONLY accept ETH/WETH tokens - be very strict
                    // Exact matches or starts with WETH/ETH (for wrapped versions)
                    if (assetUpper === "WETH" || assetUpper === "ETH" || 
                        assetUpper.startsWith("WETH ") || assetUpper.startsWith("ETH ")) {
                      detectedSymbol = "WETH";
                    }
                    // Explicitly reject anything with APE in the name on Ethereum
                  } else {
                    // On ApeChain, ONLY accept APE/WAPE tokens - be very strict
                    // Exact matches or starts with WAPE/APE (for wrapped versions)
                    if (assetUpper === "WAPE" || assetUpper === "APE" || 
                        assetUpper.startsWith("WAPE ") || assetUpper.startsWith("APE ")) {
                      detectedSymbol = "WAPE";
                    }
                    // Explicitly reject anything with ETH in the name on ApeChain
                  }
                }
                
                // Only count as payment if symbol matches the network
                if (detectedSymbol) {
                  hasPayment = true;
                  // Try to parse amount
                  try {
                    const amount = parseFloat(Utils.formatEther(valueStr));
                    if (amount > 0 && !isNaN(amount)) {
                      paymentAmount = amount.toString();
                    } else {
                      paymentAmount = "1"; // Default if can't parse
                    }
                  } catch (e) {
                    paymentAmount = "1"; // Default if can't parse
                  }
                  paymentSymbol = detectedSymbol;
                  break; // Found a payment, no need to check more
                }
              }
            }
          }
        }
      }

      // If we found ANY payment in this transaction, it's a sale!
      if (hasPayment && parseFloat(paymentAmount) > 0) {
        // Create a sale entry for each NFT that was transferred
        for (const nftTransfer of nftTransfers) {
          // The buyer is who received the NFT, seller is who sent it
          const buyer = nftTransfer.to?.toLowerCase();
          const seller = nftTransfer.from?.toLowerCase();

          if (buyer && seller && buyer !== seller) {
            allSales.push({
              buyerAddress: buyer,
              sellerAddress: seller,
              blockNumber: parseInt(nftTransfer.blockNum, 16),
              sellerFee: { amount: paymentAmount, symbol: paymentSymbol },
              protocolFee: { amount: 0, symbol: paymentSymbol },
              royaltyFee: { amount: 0, symbol: paymentSymbol },
            });
            salesFound++;
          }
        }
      }
    } catch (txError) {
      // Silently skip errors to avoid spam
      if (processedCount <= 5) {
        console.warn(`Warning: Could not check transaction ${txHash.substring(0, 10)}...: ${txError.message}`);
      }
    }
  }

  console.log(`Found ${allSales.length} confirmed sales from ${allTransfers.length} NFT transfers across ${Object.keys(transfersByTx).length} transactions.`);
  return allSales;
}

/**
 * Processes the raw sales array into leaderboard objects.
 * Filters sales based on network - Ethereum collections only track ETH/WETH,
 * ApeChain collections only track APE/WAPE.
 */
function processSales(salesArray, network) {
  const leaderboardETH = {};
  const leaderboardAPE = {};
  
  for (const sale of salesArray) {
    // Check if buyerAddress exists, if not, it's not a valid sale entry for us
    if (!sale.buyerAddress) continue;
    
    const buyer = sale.buyerAddress;
    const fees = [sale.sellerFee, sale.protocolFee, sale.royaltyFee];

    for (const fee of fees) {
      if (!fee || !fee.amount || !fee.symbol) continue;
      const amount = parseFloat(fee.amount);
      if (isNaN(amount) || amount === 0) continue; // Ignore zero-value fees

      // Network-specific filtering: only accept appropriate tokens for each network
      if (network === "eth") {
        // On Ethereum, ONLY track ETH/WETH - ignore APE/WAPE
        if (fee.symbol === "ETH" || fee.symbol === "WETH") {
          leaderboardETH[buyer] = (leaderboardETH[buyer] || 0) + amount;
        }
        // Explicitly ignore APE/WAPE on Ethereum
      } else if (network === "ape") {
        // On ApeChain, ONLY track APE/WAPE - ignore ETH/WETH
        if (fee.symbol === "APE" || fee.symbol === "WAPE") {
          leaderboardAPE[buyer] = (leaderboardAPE[buyer] || 0) + amount;
        }
        // Explicitly ignore ETH/WETH on ApeChain
      }
    }
  }
  return { leaderboardETH, leaderboardAPE };
}

/**
 * The main seeding function for a single collection.
 */
async function seedCollection(address, network, startDate) {
  console.log(`\n--- Starting seed for ${address} on ${network} ---`);

  const alchemy = (network === "eth") ? ethAlchemy : apeAlchemy;

  // 1. Get Start Block
  const startBlock = await getStartBlock(startDate, network);
  if (!startBlock) throw new Error(`Could not get start block for ${address}.`);

  // 2. Fetch All Sales (using the correct function)
  let allSales;
  if (network === 'eth') {
    allSales = await fetchEthereumSales(address, startBlock, alchemy);
  } else if (network === 'ape') {
    allSales = await fetchManualSales(address, startBlock, alchemy, "ape");
  }

  if (!allSales || allSales.length === 0) {
    console.log(`No sales found for ${address}. Skipping KV update.`);
    // Set last block anyway to avoid re-scanning
    const latestBlock = await alchemy.core.getBlockNumber();
    await kv.set(`leaderboard:${address}:lastBlock`, latestBlock);
    console.log(`--- Seed complete for ${address}. No sales found. Last block set to ${latestBlock} ---`);
    return;
  }

  // 3. Process Sales (with network filtering)
  const processedData = processSales(allSales, network);

  // 4. Save to Vercel KV
  console.log(`Saving ${Object.keys(processedData.leaderboardETH).length} ETH wallets and ${Object.keys(processedData.leaderboardAPE).length} APE wallets to KV...`);
  if (Object.keys(processedData.leaderboardETH).length > 0) {
    await kv.hset(`leaderboard:${address}:eth`, processedData.leaderboardETH);
  }
  if (Object.keys(processedData.leaderboardAPE).length > 0) {
    await kv.hset(`leaderboard:${address}:ape`, processedData.leaderboardAPE);
  }

  // 5. Save the last processed block
  const latestBlock = allSales[allSales.length - 1].blockNumber;
  await kv.set(`leaderboard:${address}:lastBlock`, latestBlock);

  console.log(`--- Seed complete for ${address}. Last block: ${latestBlock} ---`);
}

/**
 * Main script execution
 */
async function seed() {
  console.log(`Starting seed for ${COLLECTIONS_CONFIG.length} collections...`);
  try {
    for (const collection of COLLECTIONS_CONFIG) {
      await seedCollection(collection.address, collection.network, collection.startDate);
    }
    console.log("\n✅ Seeding complete for all collections!");
  } catch (error) {
    console.error("\n❌ Critical error during seeding:", error);
    process.exit(1);
  }
}

seed();
