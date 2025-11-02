const COLLECTIONS = [
  { name: "Mars Cats", address: "0xdd467a6c8ae2b39825a452e06b4fa82f73d4253d" },
  { name: "Alien Cats", address: "0xe5903df9d94cbacc0b9696137316c74a2f1d8909" },
  { name: "SSTs", address: "0xf148438326e50ec1c703cb8fc946a6b5a7884e98" },
  { name: "Abyssoria", address: "0x3e22ba4e9f3bbc02c8346b5287e6f9f4299087e1" } 
];

function formatLeaderboard(leaderboardObject) {
  // Format the leaderboard data for display
  const formatted = {
    topHolders: leaderboardObject.topHolders || [],
    topSpenders: leaderboardObject.topSpenders || [],
    recentActivity: leaderboardObject.recentActivity || []
  };
  
  return formatted;
}

function populateLeaderboard() {
  // Clear existing rows from table bodies
  const tableBodies = document.querySelectorAll('tbody');
  tableBodies.forEach(tbody => {
    tbody.innerHTML = '';
  });

  // Get selected collection
  const selectedAddress = document.getElementById('collection-selector').value;
  
  if (!selectedAddress) {
    console.log('No collection selected');
    return;
  }

  // Fetch data for the selected collection
  fetch(`/api/leaderboard?collectionAddress=${selectedAddress}`)
    .then(response => response.json())
    .then(data => {
      const formattedData = formatLeaderboard(data);
      
      // Populate top holders table
      const topHoldersBody = document.getElementById('top-holders-body');
      if (topHoldersBody && formattedData.topHolders) {
        formattedData.topHolders.forEach((holder, index) => {
          const row = document.createElement('tr');
          row.innerHTML = `
            <td>${index + 1}</td>
            <td>${holder.address}</td>
            <td>${holder.count}</td>
            <td>${holder.percentage ? holder.percentage.toFixed(2) + '%' : 'N/A'}</td>
          `;
          topHoldersBody.appendChild(row);
        });
      }

      // Populate top spenders table
      const topSpendersBody = document.getElementById('top-spenders-body');
      if (topSpendersBody && formattedData.topSpenders) {
        formattedData.topSpenders.forEach((spender, index) => {
          const row = document.createElement('tr');
          row.innerHTML = `
            <td>${index + 1}</td>
            <td>${spender.address}</td>
            <td>${spender.totalSpent ? spender.totalSpent.toFixed(4) + ' ETH' : 'N/A'}</td>
            <td>${spender.transactionCount || 0}</td>
          `;
          topSpendersBody.appendChild(row);
        });
      }

      // Populate recent activity table
      const recentActivityBody = document.getElementById('recent-activity-body');
      if (recentActivityBody && formattedData.recentActivity) {
        formattedData.recentActivity.forEach((activity, index) => {
          const row = document.createElement('tr');
          row.innerHTML = `
            <td>${index + 1}</td>
            <td>${activity.address}</td>
            <td>${activity.action || 'Unknown'}</td>
            <td>${activity.timestamp ? new Date(activity.timestamp).toLocaleString() : 'N/A'}</td>
            <td>${activity.price ? activity.price.toFixed(4) + ' ETH' : 'N/A'}</td>
          `;
          recentActivityBody.appendChild(row);
        });
      }

      // Update share button href
      const shareButton = document.getElementById('share-button');
      if (shareButton) {
        const currentUrl = window.location.origin + window.location.pathname;
        shareButton.href = `https://twitter.com/intent/tweet?text=Check out the NFT leaderboard!&url=${encodeURIComponent(currentUrl + '?collectionAddress=' + selectedAddress)}`;
      }
    })
    .catch(error => {
      console.error('Error fetching leaderboard data:', error);
      // Show error message to user
      const errorDiv = document.createElement('div');
      errorDiv.className = 'error-message';
      errorDiv.textContent = 'Failed to load leaderboard data. Please try again.';
      document.body.appendChild(errorDiv);
    });
}

function init() {
  // Populate collection selector
  const collectionSelector = document.getElementById('collection-selector');
  if (collectionSelector) {
    COLLECTIONS.forEach(collection => {
      const option = document.createElement('option');
      option.value = collection.address;
      option.textContent = collection.name;
      collectionSelector.appendChild(option);
    });
  }

  // Check URL for collection parameter
  const urlParams = new URLSearchParams(window.location.search);
  const collectionFromUrl = urlParams.get('collectionAddress');
  if (collectionFromUrl) {
    document.getElementById('collection-selector').value = collectionFromUrl;
  }

  // Populate leaderboard with initial data
  populateLeaderboard();

  // Add event listener to dropdown
  document.getElementById('collection-selector').addEventListener('change', populateLeaderboard);
}

// Initialize on page load
window.addEventListener('load', init);