/**
 * BigQuery Release Pulse - Frontend Logic
 */

document.addEventListener('DOMContentLoaded', () => {
    // State management
    let state = {
        allNotes: [],
        filteredNotes: [],
        searchQuery: '',
        selectedCategories: new Set(),
        timeframe: 'all', // 'all', '7', '30', '90'
        bookmarksOnly: false,
        sortOldestFirst: false,
        bookmarkedIds: new Set(JSON.parse(localStorage.getItem('bq_bookmarks') || '[]')),
        activeDetailNote: null
    };

    // DOM Elements
    const elements = {
        themeToggle: document.getElementById('theme-toggle'),
        refreshBtn: document.getElementById('btn-refresh-feed'),
        refreshIcon: document.querySelector('.btn-refresh .spinner-icon'),
        apiStatus: document.getElementById('api-status'),
        lastUpdatedTime: document.getElementById('last-updated-time'),
        
        // Stats
        statAll: document.querySelector('#stat-all .stat-value'),
        statFeatures: document.querySelector('#stat-features .stat-value'),
        statAnnouncements: document.querySelector('#stat-announcements .stat-value'),
        statIssues: document.querySelector('#stat-issues .stat-value'),
        
        // Filters
        searchInput: document.getElementById('search-input'),
        clearSearchBtn: document.getElementById('clear-search'),
        categoryContainer: document.getElementById('category-filters-container'),
        timeframeSelect: document.getElementById('timeframe-select'),
        favoritesToggle: document.getElementById('favorites-toggle'),
        sortOrderToggle: document.getElementById('sort-order-toggle'),
        resetFiltersBtn: document.getElementById('btn-reset-filters'),
        emptyResetBtn: document.getElementById('btn-empty-reset'),
        
        // Content Area
        skeletonLoader: document.getElementById('skeleton-loader'),
        emptyState: document.getElementById('empty-state'),
        notesFeed: document.getElementById('notes-feed'),
        resultsCountText: document.getElementById('results-count-text'),
        activeFiltersList: document.getElementById('active-filters-list'),
        
        // Drawer
        drawer: document.getElementById('detail-drawer'),
        drawerOverlay: document.getElementById('detail-drawer-overlay'),
        drawerCloseBtn: document.getElementById('close-drawer'),
        drawerBadge: document.getElementById('drawer-badge'),
        drawerDate: document.getElementById('drawer-date'),
        drawerLink: document.getElementById('drawer-official-link'),
        drawerTitle: document.getElementById('drawer-title'),
        drawerBody: document.getElementById('drawer-body'),
        drawerCopyBtn: document.getElementById('drawer-copy-btn'),
        drawerBookmarkBtn: document.getElementById('drawer-bookmark-btn'),
        
        // Notification Container
        toastContainer: document.getElementById('toast-container')
    };

    // Initialize application
    init();

    function init() {
        initTheme();
        registerEventListeners();
        fetchReleaseNotes();
    }

    /* ==========================================================================
       THEME MANAGEMENT
       ========================================================================== */
    function initTheme() {
        const savedTheme = localStorage.getItem('theme') || 'dark';
        document.documentElement.setAttribute('data-theme', savedTheme);
        updateThemeToggleIcon(savedTheme);
    }

    function toggleTheme() {
        const currentTheme = document.documentElement.getAttribute('data-theme');
        const newTheme = currentTheme === 'dark' ? 'light' : 'dark';
        document.documentElement.setAttribute('data-theme', newTheme);
        localStorage.setItem('theme', newTheme);
        updateThemeToggleIcon(newTheme);
        showToast(`Switched to ${newTheme} mode`, 'info');
    }

    function updateThemeToggleIcon(theme) {
        const icon = elements.themeToggle.querySelector('i');
        if (theme === 'dark') {
            icon.className = 'fa-solid fa-sun';
        } else {
            icon.className = 'fa-solid fa-moon';
        }
    }

    /* ==========================================================================
       DATA FETCHING
       ========================================================================== */
    async function fetchReleaseNotes() {
        setLoadingState(true);
        try {
            const response = await fetch('/api/release-notes');
            if (!response.ok) {
                throw new Error(`HTTP error! status: ${response.status}`);
            }
            const payload = await response.json();
            
            if (payload.status === 'success' || payload.status === 'partial_success') {
                state.allNotes = payload.data || [];
                
                // Update status badges
                if (payload.status === 'partial_success') {
                    setConnectionStatus('yellow', 'Limited Feed Connected (Cached)');
                    showToast('Could not load latest feed; serving cached notes.', 'warning');
                } else {
                    setConnectionStatus('green', `Live Feed Connected (${payload.source})`);
                }
                
                // Update timestamp
                elements.lastUpdatedTime.textContent = `Updated: ${payload.last_updated.split(' ')[1]}`;
                
                // Build metrics and category list
                calculateMetrics();
                renderCategoryFilters();
                
                // Process and render
                applyFiltersAndRender();
                
                if (payload.source === 'live') {
                    showToast(`Successfully loaded ${state.allNotes.length} release updates.`, 'success');
                }
            } else {
                throw new Error(payload.message || 'Unknown server error');
            }
        } catch (error) {
            console.error('Failed fetching release notes:', error);
            setConnectionStatus('red', 'Connection Error');
            showToast('Failed to fetch release notes from server.', 'error');
            
            // Render cached data if available or show empty state
            setLoadingState(false);
            if (state.allNotes.length === 0) {
                showEmptyState(true);
            }
        }
    }

    function setLoadingState(isLoading) {
        if (isLoading) {
            elements.skeletonLoader.style.display = 'flex';
            elements.notesFeed.style.display = 'none';
            elements.emptyState.style.display = 'none';
            elements.refreshIcon.classList.add('spinning');
            elements.refreshBtn.disabled = true;
        } else {
            elements.skeletonLoader.style.display = 'none';
            elements.refreshIcon.classList.remove('spinning');
            elements.refreshBtn.disabled = false;
        }
    }

    function setConnectionStatus(color, text) {
        const dot = elements.apiStatus.querySelector('.status-dot');
        const textSpan = elements.apiStatus.querySelector('.status-text');
        
        dot.className = `status-dot ${color}`;
        textSpan.textContent = text;
    }

    /* ==========================================================================
       METRICS & SIDEBAR RENDER
       ========================================================================== */
    function calculateMetrics() {
        elements.statAll.textContent = state.allNotes.length;
        
        const featureCount = state.allNotes.filter(n => n.type.toLowerCase() === 'feature').length;
        elements.statFeatures.textContent = featureCount;
        
        const announcementCount = state.allNotes.filter(n => n.type.toLowerCase() === 'announcement').length;
        elements.statAnnouncements.textContent = announcementCount;
        
        // Sum up Issues, Deprecations, and Changes for the negative/neutral column
        const issueCount = state.allNotes.filter(n => {
            const t = n.type.toLowerCase();
            return t === 'issue' || t === 'deprecated' || t === 'deprecation' || t === 'change';
        }).length;
        elements.statIssues.textContent = issueCount;
    }

    function renderCategoryFilters() {
        // Find counts for each category
        const categories = {};
        state.allNotes.forEach(note => {
            categories[note.type] = (categories[note.type] || 0) + 1;
        });

        // Clear existing container
        elements.categoryContainer.innerHTML = '';

        // Sort categories by count (descending)
        const sortedCats = Object.keys(categories).sort((a, b) => categories[b] - categories[a]);

        sortedCats.forEach(cat => {
            const count = categories[cat];
            const lowerCat = cat.toLowerCase();
            
            // Standardize css class mapping
            let classMap = 'general';
            if (lowerCat.includes('feature')) classMap = 'feature';
            else if (lowerCat.includes('issue')) classMap = 'issue';
            else if (lowerCat.includes('announc')) classMap = 'announcement';
            else if (lowerCat.includes('deprecat')) classMap = 'deprecation';
            
            const pill = document.createElement('div');
            pill.className = `filter-pill ${classMap} ${state.selectedCategories.has(cat) ? 'active' : ''}`;
            pill.dataset.category = cat;
            
            pill.innerHTML = `
                <div class="pill-type-label">
                    <span class="pill-color-dot"></span>
                    <span>${cat}</span>
                </div>
                <span class="pill-count">${count}</span>
            `;
            
            pill.addEventListener('click', () => {
                toggleCategoryFilter(cat);
            });
            
            elements.categoryContainer.appendChild(pill);
        });
    }

    function toggleCategoryFilter(category) {
        if (state.selectedCategories.has(category)) {
            state.selectedCategories.delete(category);
        } else {
            state.selectedCategories.add(category);
        }
        
        // Re-render categories to reflect active state
        renderCategoryFilters();
        applyFiltersAndRender();
    }

    /* ==========================================================================
       FILTER & SORTING LOGIC
       ========================================================================== */
    function applyFiltersAndRender() {
        setLoadingState(false);
        elements.notesFeed.style.display = 'flex';
        
        let filtered = [...state.allNotes];

        // 1. Text Search Filter (Title, Body, Type)
        if (state.searchQuery) {
            const query = state.searchQuery.toLowerCase();
            filtered = filtered.filter(note => {
                const inTitle = note.date.toLowerCase().includes(query);
                const inType = note.type.toLowerCase().includes(query);
                const inBody = note.body.toLowerCase().includes(query);
                return inTitle || inType || inBody;
            });
        }

        // 2. Category Filter
        if (state.selectedCategories.size > 0) {
            filtered = filtered.filter(note => state.selectedCategories.has(note.type));
        }

        // 3. Timeframe Filter
        if (state.timeframe !== 'all') {
            const daysLimit = parseInt(state.timeframe);
            const limitDate = new Date();
            limitDate.setDate(limitDate.getDate() - daysLimit);
            
            filtered = filtered.filter(note => {
                if (!note.iso_date) return false;
                const noteDate = new Date(note.iso_date);
                return noteDate >= limitDate;
            });
        }

        // 4. Bookmarks Only Filter
        if (state.bookmarksOnly) {
            filtered = filtered.filter(note => state.bookmarkedIds.has(note.id));
        }

        // 5. Sorting
        filtered.sort((a, b) => {
            const dateA = new Date(a.iso_date || 0);
            const dateB = new Date(b.iso_date || 0);
            return state.sortOldestFirst ? dateA - dateB : dateB - dateA;
        });

        state.filteredNotes = filtered;
        
        // Render results UI
        renderActiveFiltersBadges();
        renderFeed();
    }

    function renderActiveFiltersBadges() {
        elements.activeFiltersList.innerHTML = '';
        
        let activeCount = 0;
        
        // Search query badge
        if (state.searchQuery) {
            createBadge(`Search: "${state.searchQuery}"`, () => {
                state.searchQuery = '';
                elements.searchInput.value = '';
                elements.clearSearchBtn.style.display = 'none';
                applyFiltersAndRender();
            });
            activeCount++;
        }
        
        // Category badges
        state.selectedCategories.forEach(cat => {
            createBadge(`Type: ${cat}`, () => {
                toggleCategoryFilter(cat);
            });
            activeCount++;
        });
        
        // Timeframe badge
        if (state.timeframe !== 'all') {
            createBadge(`Timeframe: Last ${state.timeframe} days`, () => {
                state.timeframe = 'all';
                elements.timeframeSelect.value = 'all';
                applyFiltersAndRender();
            });
            activeCount++;
        }
        
        // Bookmarks badge
        if (state.bookmarksOnly) {
            createBadge('Bookmarked Only', () => {
                state.bookmarksOnly = false;
                elements.favoritesToggle.checked = false;
                applyFiltersAndRender();
            });
            activeCount++;
        }

        // Update count text
        if (activeCount > 0) {
            elements.resultsCountText.textContent = `Found ${state.filteredNotes.length} matching updates`;
        } else {
            elements.resultsCountText.textContent = `Showing all ${state.allNotes.length} release notes`;
        }
    }

    function createBadge(text, onRemove) {
        const badge = document.createElement('div');
        badge.className = 'filter-badge';
        badge.innerHTML = `
            <span>${text}</span>
            <button aria-label="Remove filter"><i class="fa-solid fa-xmark"></i></button>
        `;
        badge.querySelector('button').addEventListener('click', onRemove);
        elements.activeFiltersList.appendChild(badge);
    }

    /* ==========================================================================
       FEED RENDER
       ========================================================================== */
    function renderFeed() {
        elements.notesFeed.innerHTML = '';
        
        if (state.filteredNotes.length === 0) {
            showEmptyState(true);
            return;
        }
        
        showEmptyState(false);
        
        state.filteredNotes.forEach(note => {
            const card = document.createElement('article');
            const lowerType = note.type.toLowerCase();
            
            // Dynamic theme class
            let catClass = 'general';
            if (lowerType.includes('feature')) catClass = 'feature';
            else if (lowerType.includes('issue')) catClass = 'issue';
            else if (lowerType.includes('announc')) catClass = 'announcement';
            else if (lowerType.includes('deprecat')) catClass = 'deprecation';
            
            card.className = `release-card ${catClass}`;
            card.dataset.id = note.id;
            
            const isBookmarked = state.bookmarkedIds.has(note.id);
            const relativeDate = getRelativeDate(note.iso_date);
            
            // Clean/Truncate preview body for card list (avoid nested blocks, render nicely)
            // Just output standard content but handle clicks separately
            card.innerHTML = `
                <div class="card-timeline-indicator"></div>
                <div class="card-header">
                    <div class="header-meta-group">
                        <span class="badge ${catClass}">${note.type}</span>
                        <span class="card-date" title="${note.iso_date || ''}">
                            <i class="fa-regular fa-calendar"></i> ${note.date}
                            <span class="text-muted" style="font-size: 11px;">(${relativeDate})</span>
                        </span>
                    </div>
                    <div class="card-actions">
                        <button class="action-btn copy-btn" title="Copy Markdown" aria-label="Copy note">
                            <i class="fa-solid fa-copy"></i>
                        </button>
                        <button class="action-btn bookmark-btn ${isBookmarked ? 'active-bookmark' : ''}" title="Bookmark note" aria-label="Bookmark note">
                            <i class="fa-solid fa-bookmark"></i>
                        </button>
                    </div>
                </div>
                <div class="card-body">
                    ${note.body}
                </div>
            `;
            
            // Event Listeners for Actions inside card
            const bookmarkBtn = card.querySelector('.bookmark-btn');
            bookmarkBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                toggleBookmark(note.id);
            });
            
            const copyBtn = card.querySelector('.copy-btn');
            copyBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                copyNoteToClipboard(note);
            });
            
            // Card click opens detail drawer
            card.addEventListener('click', () => {
                openDetailDrawer(note);
            });
            
            elements.notesFeed.appendChild(card);
        });
    }

    function showEmptyState(show) {
        if (show) {
            elements.notesFeed.style.display = 'none';
            elements.emptyState.style.display = 'flex';
        } else {
            elements.emptyState.style.display = 'none';
        }
    }

    /* ==========================================================================
       DRAWER MANAGEMENT
       ========================================================================== */
    function openDetailDrawer(note) {
        state.activeDetailNote = note;
        const lowerType = note.type.toLowerCase();
        
        let catClass = 'general';
        if (lowerType.includes('feature')) catClass = 'feature';
        else if (lowerType.includes('issue')) catClass = 'issue';
        else if (lowerType.includes('announc')) catClass = 'announcement';
        else if (lowerType.includes('deprecat')) catClass = 'deprecation';
        
        // Populate fields
        elements.drawerBadge.className = `badge ${catClass}`;
        elements.drawerBadge.textContent = note.type;
        elements.drawerDate.innerHTML = `<i class="fa-regular fa-calendar"></i> ${note.date} (${getRelativeDate(note.iso_date)})`;
        elements.drawerLink.href = note.link || '#';
        
        if (note.link) {
            elements.drawerLink.style.display = 'inline-flex';
        } else {
            elements.drawerLink.style.display = 'none';
        }
        
        elements.drawerTitle.textContent = `${note.type} Update - ${note.date}`;
        elements.drawerBody.innerHTML = note.body;
        
        // Update bookmark action button state in drawer
        const isBookmarked = state.bookmarkedIds.has(note.id);
        updateDrawerBookmarkButton(isBookmarked);
        
        // Show Drawer
        elements.drawer.classList.add('active');
        elements.drawerOverlay.classList.add('active');
        elements.drawer.setAttribute('aria-hidden', 'false');
    }

    function closeDetailDrawer() {
        elements.drawer.classList.remove('active');
        elements.drawerOverlay.classList.remove('active');
        elements.drawer.setAttribute('aria-hidden', 'true');
        state.activeDetailNote = null;
    }

    function updateDrawerBookmarkButton(isBookmarked) {
        if (isBookmarked) {
            elements.drawerBookmarkBtn.innerHTML = '<i class="fa-solid fa-bookmark"></i> Remove Bookmark';
            elements.drawerBookmarkBtn.className = 'btn btn-secondary';
        } else {
            elements.drawerBookmarkBtn.innerHTML = '<i class="fa-solid fa-bookmark"></i> Bookmark Note';
            elements.drawerBookmarkBtn.className = 'btn btn-primary';
        }
    }

    /* ==========================================================================
       USER ACTIONS (BOOKMARKS / CLIPBOARD)
       ========================================================================== */
    function toggleBookmark(noteId) {
        const isBookmarked = state.bookmarkedIds.has(noteId);
        
        if (isBookmarked) {
            state.bookmarkedIds.delete(noteId);
            showToast('Bookmark removed', 'info');
        } else {
            state.bookmarkedIds.add(noteId);
            showToast('Bookmark saved successfully', 'success');
        }
        
        // Save back to local storage
        localStorage.setItem('bq_bookmarks', JSON.stringify(Array.from(state.bookmarkedIds)));
        
        // Refresh items in feed list
        const cardBookmarkBtn = document.querySelector(`.release-card[data-id="${noteId}"] .bookmark-btn`);
        if (cardBookmarkBtn) {
            if (state.bookmarkedIds.has(noteId)) {
                cardBookmarkBtn.classList.add('active-bookmark');
            } else {
                cardBookmarkBtn.classList.remove('active-bookmark');
            }
        }
        
        // If active in drawer, update the button in drawer
        if (state.activeDetailNote && state.activeDetailNote.id === noteId) {
            updateDrawerBookmarkButton(!isBookmarked);
        }
        
        // If "Bookmarks Only" filter is active, we need to re-render feed immediately
        if (state.bookmarksOnly) {
            applyFiltersAndRender();
        }
    }

    function copyNoteToClipboard(note) {
        // Strip html to write clean markdown string
        const cleanBody = note.body
            .replace(/<p>/gi, '')
            .replace(/<\/p>/gi, '\n\n')
            .replace(/<code>/gi, '`')
            .replace(/<\/code>/gi, '`')
            .replace(/<a href="([^"]+)">([^<]+)<\/a>/gi, '[$2]($1)')
            .replace(/<li>/gi, '* ')
            .replace(/<\/li>/gi, '\n')
            .replace(/<ul>/gi, '')
            .replace(/<\/ul>/gi, '\n')
            .replace(/<h3[^>]*>.*?<\/h3>/gi, '')
            .trim();
            
        const textToCopy = `### BigQuery ${note.type} Update (${note.date})\n\n${cleanBody}\n\n*Source: ${note.link}*`;
        
        navigator.clipboard.writeText(textToCopy)
            .then(() => {
                showToast('Release note copied as Markdown!', 'success');
            })
            .catch(err => {
                console.error('Error copying text to clipboard:', err);
                showToast('Failed to copy to clipboard', 'error');
            });
    }

    /* ==========================================================================
       TOAST NOTIFICATION ENGINE
       ========================================================================== */
    function showToast(message, type = 'info') {
        const toast = document.createElement('div');
        toast.className = `toast ${type}`;
        
        let iconClass = 'fa-solid fa-circle-info';
        if (type === 'success') iconClass = 'fa-solid fa-circle-check';
        else if (type === 'warning') iconClass = 'fa-solid fa-triangle-exclamation';
        else if (type === 'error') iconClass = 'fa-solid fa-circle-xmark';
        
        toast.innerHTML = `
            <div style="display: flex; align-items: center; gap: 8px;">
                <i class="${iconClass}"></i>
                <span class="toast-message">${message}</span>
            </div>
            <button class="toast-close" aria-label="Close notification"><i class="fa-solid fa-xmark"></i></button>
        `;
        
        // Close event
        const closeBtn = toast.querySelector('.toast-close');
        closeBtn.addEventListener('click', () => {
            toast.remove();
        });
        
        elements.toastContainer.appendChild(toast);
        
        // Auto-remove after 4.5s
        setTimeout(() => {
            if (toast.parentNode) {
                toast.style.animation = 'none'; // reset animation for transition if wanted
                toast.style.opacity = '0';
                toast.style.transform = 'translateY(10px)';
                toast.style.transition = 'all 0.3s ease';
                setTimeout(() => toast.remove(), 300);
            }
        }, 4500);
    }

    /* ==========================================================================
       UTILITY FUNCTIONS
       ========================================================================== */
    function getRelativeDate(isoDateStr) {
        if (!isoDateStr) return 'Unknown';
        
        try {
            const date = new Date(isoDateStr);
            const now = new Date();
            
            // Set both to midnight to count full days
            const dateMidnight = new Date(date.getFullYear(), date.getMonth(), date.getDate());
            const nowMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate());
            
            const diffTime = nowMidnight - dateMidnight;
            const diffDays = Math.floor(diffTime / (1000 * 60 * 60 * 24));
            
            if (diffDays === 0) return 'Today';
            if (diffDays === 1) return 'Yesterday';
            if (diffDays < 7) return `${diffDays} days ago`;
            if (diffDays < 30) {
                const weeks = Math.floor(diffDays / 7);
                return weeks === 1 ? '1 week ago' : `${weeks} weeks ago`;
            }
            const months = Math.floor(diffDays / 30);
            return months === 1 ? '1 month ago' : `${months} months ago`;
        } catch (e) {
            return 'Recent';
        }
    }

    /* ==========================================================================
       EVENT LISTENERS
       ========================================================================== */
    function registerEventListeners() {
        // Theme
        elements.themeToggle.addEventListener('click', toggleTheme);
        
        // Refresh
        elements.refreshBtn.addEventListener('click', fetchReleaseNotes);
        
        // Search
        let searchTimeout;
        elements.searchInput.addEventListener('input', (e) => {
            state.searchQuery = e.target.value.trim();
            elements.clearSearchBtn.style.display = state.searchQuery ? 'block' : 'none';
            
            // Debounce filtering to maintain UI speed
            clearTimeout(searchTimeout);
            searchTimeout = setTimeout(() => {
                applyFiltersAndRender();
            }, 200);
        });
        
        elements.clearSearchBtn.addEventListener('click', () => {
            elements.searchInput.value = '';
            state.searchQuery = '';
            elements.clearSearchBtn.style.display = 'none';
            applyFiltersAndRender();
        });
        
        // Filters
        elements.timeframeSelect.addEventListener('change', (e) => {
            state.timeframe = e.target.value;
            applyFiltersAndRender();
        });
        
        elements.favoritesToggle.addEventListener('change', (e) => {
            state.bookmarksOnly = e.target.checked;
            applyFiltersAndRender();
        });
        
        elements.sortOrderToggle.addEventListener('change', (e) => {
            state.sortOldestFirst = e.target.checked;
            applyFiltersAndRender();
        });
        
        // Reset Buttons
        const resetAllFilters = () => {
            state.searchQuery = '';
            state.selectedCategories.clear();
            state.timeframe = 'all';
            state.bookmarksOnly = false;
            state.sortOldestFirst = false;
            
            elements.searchInput.value = '';
            elements.clearSearchBtn.style.display = 'none';
            elements.timeframeSelect.value = 'all';
            elements.favoritesToggle.checked = false;
            elements.sortOrderToggle.checked = false;
            
            renderCategoryFilters();
            applyFiltersAndRender();
            showToast('All filters reset', 'info');
        };
        
        elements.resetFiltersBtn.addEventListener('click', resetAllFilters);
        elements.emptyResetBtn.addEventListener('click', resetAllFilters);
        
        // Drawer Actions
        elements.drawerCloseBtn.addEventListener('click', closeDetailDrawer);
        elements.drawerOverlay.addEventListener('click', closeDetailDrawer);
        
        elements.drawerCopyBtn.addEventListener('click', () => {
            if (state.activeDetailNote) {
                copyNoteToClipboard(state.activeDetailNote);
            }
        });
        
        elements.drawerBookmarkBtn.addEventListener('click', () => {
            if (state.activeDetailNote) {
                toggleBookmark(state.activeDetailNote.id);
            }
        });
        
        // Keyboard ESC key to close drawer
        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape') {
                closeDetailDrawer();
            }
        });
    }
});
