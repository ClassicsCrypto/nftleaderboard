//
// === ENTIRE FILE: api/update.js ===
//
import { kv } from "@vercel/kv";
import { Alchemy, Network, Utils, AssetTransfersCategory } from "alchemy-sdk";

// --- Alchemy SDK Setup ---
const ethAlchemy = new Alchemy({
  apiKey: process.env.ETH_ALCHEMY_API_KEY,
  network: Network.ETH_MAINNET,
});
const apeAlchemy = new Alchemy({
  apiKey: process.env.APE_ALCHEMY_API_KEY,
  network: Network.APE_MAINNET,
  // If 'Network.APE_MAINNET' fails, try: network: 'ape-mainnet'
});

export const maxDuration = 300; // 5-minute timeout

// --- Utility Functions ---

/**
 * PROCESS 1: The EASY way for Ethereum.
 */
async function fetchEthereumSales(collectionAddress, startBlock, alchemy) {
  let allSales = [];
  let pageKey;
  try {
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
    return allSales;
  } catch (error) {
    console.error(`Error in fetchEthereumSales for ${collectionAddress}:`, error);
    throw new Error(`Failed to fetch sales: ${error.message}`);
  }
}

/**
 * PROCESS 2: The HARD way for ApeChain.
 * First tries getNFTSales (might work now), then falls back to manual detection.
 */
async function fetchApeChainSales(collectionAddress, startBlock, alchemy) {
  // Try the easy way first - getNFTSales might work for ApeChain now
  try {
    console.log(`Attempting to fetch sales for ${collectionAddress} (ApeChain) using getNFTSales...`);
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
  } catch (error) {
    console.log(`⚠️  getNFTSales not supported for ApeChain (${error.message}), using manual detection...`);
  }

  // Fallback to manual detection
  console.log(`Fetching all transfers for ${collectionAddress} (ApeChain) from block ${startBlock} using getAssetTransfers...`);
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
      let paymentSymbol = alchemy === apeAlchemy ? "APE" : "ETH";
      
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
                paymentSymbol = alchemy === apeAlchemy ? "APE" : "ETH";
              }
            } catch (e) {
              // If parsing fails but value string is non-zero, assume it's a payment
              hasPayment = true;
              paymentAmount = "1"; // Default to 1 if we can't parse
              paymentSymbol = alchemy === apeAlchemy ? "APE" : "ETH";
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
                
                // Determine symbol
                if (txfer.category === AssetTransfersCategory.ERC20) {
                  const assetUpper = (txfer.asset || "").toUpperCase();
                  paymentSymbol = assetUpper.includes("ETH") ? "WETH" : "WAPE";
                } else {
                  paymentSymbol = txfer.asset?.toUpperCase() === "ETH" ? "ETH" : "APE";
                }
                break; // Found a payment, no need to check more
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
 */
function processSales(salesArray) {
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

      if (fee.symbol === "ETH" || fee.symbol === "WETH") {
        leaderboardETH[buyer] = (leaderboardETH[buyer] || 0) + amount;
      } else if (fee.symbol === "APE" || fee.symbol === "WAPE") { // <-- UPDATED LOGIC HERE
        leaderboardAPE[buyer] = (leaderboardAPE[buyer] || 0) + amount;
      }
    }
  }
  return { leaderboardETH, leaderboardAPE };
}

// --- Main Serverless Function Handler ---

export default async function handler(request, response) {
  const { collectionAddress, network } = request.query;
  if (!collectionAddress || !network) {
    return response.status(400).send("Missing 'collectionAddress' or 'network' query parameter");
  }
  console.log(`Update job started for ${collectionAddress} on ${network}`);

  try {
    const alchemy = (network === "eth") ? ethAlchemy : apeAlchemy;
    const lastBlock = (await kv.get(`leaderboard:${collectionAddress}:lastBlock`)) || 0;
    const startBlock = lastBlock + 1;

    let newSales;
    if (network === 'eth') {
      newSales = await fetchEthereumSales(collectionAddress, startBlock, alchemy);
    } else if (network === 'ape') {
      newSales = await fetchApeChainSales(collectionAddress, startBlock, alchemy);
    } else {
      return response.status(400).send(`Unsupported network: ${network}`);
    }

    if (!newSales || newSales.length === 0) {
      // No sales, but we should update the block number to avoid re-scanning
      const latestBlock = await alchemy.core.getBlockNumber();
      await kv.set(`leaderboard:${collectionAddress}:lastBlock`, latestBlock);
      console.log(`No new sales found for ${collectionAddress}. Last block updated to ${latestBlock}.`);
      return response.status(200).send("No new sales found.");
    }

    console.log(`Found ${newSales.length} new sales for ${collectionAddress}.`);
    const newSalesData = processSales(newSales);

    // Update KV store
    for (const [buyer, volume] of Object.entries(newSalesData.leaderboardETH)) {
      await kv.hincrby(`leaderboard:${collectionAddress}:eth`, buyer, volume);
    }
    for (const [buyer, volume] of Object.entries(newSalesData.leaderboardAPE)) {
      await kv.hincrby(`leaderboard:${collectionAddress}:ape`, buyer, volume);
    }

    const newLastBlock = newSales[newSales.length - 1].blockNumber;
    await kv.set(`leaderboard:${collectionAddress}:lastBlock`, newLastBlock);

    console.log(`Update complete for ${collectionAddress}. New last block: ${newLastBlock}`);
    return response.status(200).send(`Updated ${newSales.length} sales.`);
  } catch (error) {
    console.error(`Cron job failed for ${collectionAddress}:`, error);
    return response.status(500).send(`Server error: ${error.message}`);
  }
}
