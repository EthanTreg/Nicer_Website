/**
 * Global search functionality for NASA NICER website
 */

class GlobalSearch {
  constructor() {
    this.searchData = [];
    this.searchIndex = null;
    this.init();
  }

  init() {
    this.createSearchModal();
    this.setupKeyboardShortcuts();
    this.buildSearchIndex();
  }

  createSearchModal() {
    const modalHTML = `
      <div id="search-modal" class="search-modal">
        <div class="search-modal__overlay" onclick="closeSearchModal()"></div>
        <div class="search-modal__content">
          <div class="search-modal__header">
            <div class="search-modal__input-wrapper">
              <i class="fas fa-search search-modal__input-icon"></i>
              <input
                type="text"
                id="global-search-input"
                class="search-modal__input"
                placeholder="Search NICER data, documentation, and features..."
                autocomplete="off"
              >
              <kbd class="search-modal__shortcut">ESC</kbd>
            </div>
          </div>
          <div class="search-results" id="search-results">
            <div class="search-results__suggestions">
              <div class="search-results__category">
                <h4 class="search-results__category-title">Quick Actions</h4>
                <div class="search-results__suggestion-list">
                  <a href="/plots/" class="search-results__suggestion">
                    <i class="fas fa-chart-line search-results__suggestion-icon"></i>
                    <span>Interactive Analysis</span>
                  </a>
                  <a href="/browser/" class="search-results__suggestion">
                    <i class="fas fa-database search-results__suggestion-icon"></i>
                    <span>Browse Data Archive</span>
                  </a>
                  <a href="/about/" class="search-results__suggestion">
                    <i class="fas fa-info-circle search-results__suggestion-icon"></i>
                    <span>About NICER Mission</span>
                  </a>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    `;

    document.body.insertAdjacentHTML('beforeend', modalHTML);
    this.setupSearchInput();
  }

  setupSearchInput() {
    const searchInput = document.getElementById('global-search-input');
    const searchResults = document.getElementById('search-results');

    searchInput.addEventListener('input', (e) => {
      const query = e.target.value.trim();
      if (query.length > 2) {
        this.performSearch(query);
      } else {
        this.showDefaultSuggestions();
      }
    });

    searchInput.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        this.closeSearchModal();
      }
    });
  }

  setupKeyboardShortcuts() {
    document.addEventListener('keydown', (e) => {
      // Ctrl/Cmd + K to open search
      if ((e.ctrlKey || e.metaKey) && e.key === 'k') {
        e.preventDefault();
        this.openSearchModal();
      }

      // Escape to close search
      if (e.key === 'Escape') {
        this.closeSearchModal();
      }
    });
  }

  buildSearchIndex() {
    // Build a searchable index of content
    this.searchData = [
      {
        title: 'Interactive Plots',
        description:
          'Analyze NICER data with interactive visualizations including light curves, spectra, and timing analysis.',
        url: '/plots/',
        category: 'Analysis Tools',
        keywords: [
          'plots',
          'analysis',
          'visualization',
          'light curve',
          'spectrum',
          'timing',
        ],
      },
      {
        title: 'Data Archive',
        description:
          'Browse and download NICER observation data from the comprehensive mission archive.',
        url: '/browser/',
        category: 'Data Access',
        keywords: [
          'data',
          'archive',
          'browse',
          'download',
          'observations',
          'files',
        ],
      },
      {
        title: 'About NICER',
        description:
          'Learn about the NICER mission, its scientific goals, and instrumental capabilities.',
        url: '/about/',
        category: 'Information',
        keywords: [
          'about',
          'mission',
          'science',
          'neutron stars',
          'x-ray',
          'timing',
        ],
      },
      {
        title: 'X-ray Timing Analysis',
        description:
          'Perform precise timing analysis of neutron star observations with microsecond accuracy.',
        url: '/plots/',
        category: 'Analysis',
        keywords: [
          'timing',
          'x-ray',
          'microsecond',
          'precision',
          'analysis',
          'neutron star',
        ],
      },
      {
        title: 'Spectral Analysis',
        description:
          'Study X-ray spectra to understand neutron star atmospheres and emission mechanisms.',
        url: '/plots/',
        category: 'Analysis',
        keywords: [
          'spectral',
          'spectrum',
          'energy',
          'atmosphere',
          'emission',
          'analysis',
        ],
      },
    ];
  }

  performSearch(query) {
    const results = this.searchData.filter((item) => {
      const searchText = (
        item.title +
        ' ' +
        item.description +
        ' ' +
        item.keywords.join(' ')
      ).toLowerCase();
      return searchText.includes(query.toLowerCase());
    });

    this.displayResults(results, query);
  }

  displayResults(results, query) {
    const searchResults = document.getElementById('search-results');

    if (results.length === 0) {
      searchResults.innerHTML = `
        <div class="search-results__suggestions">
          <div class="search-results__category">
            <p class="search-results__empty">
              No results found for "${query}". Try different keywords or browse our sections.
            </p>
          </div>
        </div>
      `;
      return;
    }

    const resultsHTML = results
      .map(
        (result) => `
      <div class="search-results__item" onclick="window.location.href='${
        result.url
      }'">
        <div class="search-results__item-title">${this.highlightQuery(
          result.title,
          query,
        )}</div>
        <div class="search-results__item-description">${this.highlightQuery(
          result.description,
          query,
        )}</div>
        <div class="search-results__item-path">${result.category}</div>
      </div>
    `,
      )
      .join('');

    searchResults.innerHTML = `
      <div class="search-results__list">
        ${resultsHTML}
      </div>
    `;
  }

  highlightQuery(text, query) {
    const regex = new RegExp(`(${query})`, 'gi');
    return text.replace(
      regex,
      '<mark class="search-results__highlight">$1</mark>',
    );
  }

  showDefaultSuggestions() {
    const searchResults = document.getElementById('search-results');
    searchResults.innerHTML = `
      <div class="search-results__suggestions">
        <div class="search-results__category">
          <h4 class="search-results__category-title">Quick Actions</h4>
          <div class="search-results__suggestion-list">
            <a href="/plots/" class="search-results__suggestion">
              <i class="fas fa-chart-line search-results__suggestion-icon"></i>
              <span>Interactive Analysis</span>
            </a>
            <a href="/browser/" class="search-results__suggestion">
              <i class="fas fa-database search-results__suggestion-icon"></i>
              <span>Browse Data Archive</span>
            </a>
            <a href="/about/" class="search-results__suggestion">
              <i class="fas fa-info-circle search-results__suggestion-icon"></i>
              <span>About NICER Mission</span>
            </a>
          </div>
        </div>
        <div class="search-results__category">
          <h4 class="search-results__category-title">Popular Searches</h4>
          <div class="search-results__suggestion-list">
            <div class="search-results__suggestion" onclick="document.getElementById('global-search-input').value='light curve'; document.getElementById('global-search-input').dispatchEvent(new Event('input'));">
              <i class="fas fa-wave-square search-results__suggestion-icon"></i>
              <span>Light Curve Analysis</span>
            </div>
            <div class="search-results__suggestion" onclick="document.getElementById('global-search-input').value='spectrum'; document.getElementById('global-search-input').dispatchEvent(new Event('input'));">
              <i class="fas fa-chart-area search-results__suggestion-icon"></i>
              <span>Spectral Analysis</span>
            </div>
            <div class="search-results__suggestion" onclick="document.getElementById('global-search-input').value='timing'; document.getElementById('global-search-input').dispatchEvent(new Event('input'));">
              <i class="fas fa-clock search-results__suggestion-icon"></i>
              <span>Timing Analysis</span>
            </div>
          </div>
        </div>
      </div>
    `;
  }

  openSearchModal() {
    const modal = document.getElementById('search-modal');
    const input = document.getElementById('global-search-input');

    modal.classList.add('is-open');
    setTimeout(() => {
      input.focus();
    }, 100);

    this.showDefaultSuggestions();
  }

  closeSearchModal() {
    const modal = document.getElementById('search-modal');
    const input = document.getElementById('global-search-input');

    modal.classList.remove('is-open');
    input.value = '';
  }
}

// Global functions for modal control
window.openSearchModal = function () {
  if (window.globalSearch) {
    window.globalSearch.openSearchModal();
  }
};

window.closeSearchModal = function () {
  if (window.globalSearch) {
    window.globalSearch.closeSearchModal();
  }
};

// Initialize when DOM is ready
document.addEventListener('DOMContentLoaded', () => {
  window.globalSearch = new GlobalSearch();
});
