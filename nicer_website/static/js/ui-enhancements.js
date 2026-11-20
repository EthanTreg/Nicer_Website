/**
 * Enhanced UI interactions for NASA NICER website
 * Provides smooth animations and improved user experience
 */

// Wait for DOM to be ready
document.addEventListener('DOMContentLoaded', function () {
  initializeEnhancements();
});

function initializeEnhancements() {
  // Add smooth fade-in animations
  setupScrollAnimations();

  // Enhanced navigation
  setupNavigationEnhancements();

  // Add loading states for buttons
  setupButtonEnhancements();

  // Initialize tooltips
  setupTooltips();

  // Add keyboard shortcuts
  setupKeyboardShortcuts();
}

/**
 * Setup scroll-triggered animations
 */
function setupScrollAnimations() {
  const observer = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          entry.target.classList.add('fade-in');

          // Add staggered animation for grid items
          if (entry.target.classList.contains('grid')) {
            const children = entry.target.children;
            Array.from(children).forEach((child, index) => {
              setTimeout(() => {
                child.classList.add('fade-in');
              }, index * 100);
            });
          }
        }
      });
    },
    {
      threshold: 0.1,
      rootMargin: '0px 0px -50px 0px',
    },
  );

  // Observe elements for animation
  document
    .querySelectorAll('.card, .feature, .stat-card, .grid')
    .forEach((el) => {
      observer.observe(el);
    });
}

/**
 * Enhanced navigation with active states
 */
function setupNavigationEnhancements() {
  const navLinks = document.querySelectorAll('.site-header__link');
  const currentPath = window.location.pathname;

  navLinks.forEach((link) => {
    // Highlight active navigation item
    if (link.getAttribute('href') === currentPath) {
      link.classList.add('active');
    }

    // Add ripple effect on click
    link.addEventListener('click', function (e) {
      createRippleEffect(e, this);
    });
  });
}

/**
 * Create ripple effect for buttons and links
 */
function createRippleEffect(event, element) {
  const ripple = document.createElement('span');
  const rect = element.getBoundingClientRect();
  const size = Math.max(rect.width, rect.height);
  const x = event.clientX - rect.left - size / 2;
  const y = event.clientY - rect.top - size / 2;

  ripple.className = 'ripple';
  ripple.style.setProperty('--ripple-size', `${size}px`);
  ripple.style.setProperty('--ripple-x', `${x}px`);
  ripple.style.setProperty('--ripple-y', `${y}px`);

  element.classList.add('has-ripple');
  element.appendChild(ripple);

  setTimeout(() => {
    ripple.remove();
  }, 600);
}

/**
 * Enhanced button interactions
 */
function setupButtonEnhancements() {
  const buttons = document.querySelectorAll('.btn, button');

  buttons.forEach((button) => {
    // Add loading state for buttons with data-loading attribute
    button.addEventListener('click', function () {
      if (this.dataset.loading === 'true') {
        showButtonLoading(this);
      }
    });

  });
}

/**
 * Show loading state for button
 */
function showButtonLoading(button) {
  const originalText = button.innerHTML;
  const originalWidth = button.offsetWidth;

  button.style.setProperty('--loading-width', `${originalWidth}px`);
  button.classList.add('is-loading');
  button.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Loading...';
  button.disabled = true;

  // Store original state for restoration
  button.dataset.originalText = originalText;

  // Auto-restore after 3 seconds if not manually restored
  setTimeout(() => {
    if (button.dataset.originalText) {
      restoreButtonState(button);
    }
  }, 3000);
}

/**
 * Restore button to original state
 */
function restoreButtonState(button) {
  if (button.dataset.originalText) {
    button.innerHTML = button.dataset.originalText;
    button.disabled = false;
    button.classList.remove('is-loading');
    button.style.removeProperty('--loading-width');
    delete button.dataset.originalText;
  }
}

/**
 * Setup tooltips for elements with title attributes
 */
function setupTooltips() {
  const elementsWithTooltips = document.querySelectorAll('[title]');

  elementsWithTooltips.forEach((element) => {
    const tooltipText = element.getAttribute('title');
    element.removeAttribute('title'); // Remove default tooltip

    const tooltip = document.createElement('div');
    tooltip.className = 'tooltip';
    tooltip.textContent = tooltipText;

    document.body.appendChild(tooltip);

    element.addEventListener('mouseenter', function (e) {
      const rect = element.getBoundingClientRect();
      tooltip.style.setProperty(
        '--tooltip-x',
        `${rect.left + rect.width / 2 - tooltip.offsetWidth / 2}px`,
      );
      tooltip.style.setProperty(
        '--tooltip-y',
        `${rect.top - tooltip.offsetHeight - 10}px`,
      );
      tooltip.classList.add('is-visible');
    });

    element.addEventListener('mouseleave', function () {
      tooltip.classList.remove('is-visible');
    });
  });
}

/**
 * Setup keyboard shortcuts
 */
function setupKeyboardShortcuts() {
  document.addEventListener('keydown', function (e) {
    // Ctrl/Cmd + K for search (if search exists)
    if ((e.ctrlKey || e.metaKey) && e.key === 'k') {
      e.preventDefault();
      const searchInput = document.querySelector(
        'input[type="search"], input[name="search"]',
      );
      if (searchInput) {
        searchInput.focus();
      }
    }

    // Escape to close modals or clear selections
    if (e.key === 'Escape') {
      const activeModal = document.querySelector('.modal.active');
      if (activeModal) {
        activeModal.classList.remove('active');
      }
    }
  });
}

/**
 * Utility function to show notifications
 */
function showNotification(message, type = 'info', duration = 3000) {
  const notification = document.createElement('div');
  notification.className = `notification notification--${type}`;
  notification.innerHTML = `
    <div class="notification__content">
      <i class="fas fa-${getNotificationIcon(type)}"></i>
      <span>${message}</span>
      <button class="notification__close" onclick="this.parentElement.parentElement.remove()">
        <i class="fas fa-times"></i>
      </button>
    </div>
  `;

  document.body.appendChild(notification);

  // Trigger animation
  setTimeout(() => {
    notification.classList.add('is-visible');
  }, 100);

  // Auto remove
  setTimeout(() => {
    notification.classList.remove('is-visible');
    setTimeout(() => notification.remove(), 300);
  }, duration);
}

function getNotificationIcon(type) {
  const icons = {
    success: 'check-circle',
    error: 'exclamation-circle',
    warning: 'exclamation-triangle',
    info: 'info-circle',
  };
  return icons[type] || 'info-circle';
}

// Export functions for global use
window.NICEREnhancements = {
  showNotification,
  showButtonLoading,
  restoreButtonState,
  createRippleEffect,
};
