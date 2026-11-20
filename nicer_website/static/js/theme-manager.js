/**
 * Dark theme support for NASA NICER website
 */

class ThemeManager {
  constructor() {
    this.darkMode = localStorage.getItem('darkMode') === 'true';
    this.init();
  }

  init() {
    // Apply saved theme
    if (this.darkMode) {
      document.documentElement.classList.add('dark');
    }

    // Create theme toggle button
    this.createThemeToggle();
  }

  createThemeToggle() {
    const themeToggle = document.createElement('button');
    themeToggle.className = 'theme-toggle';
    themeToggle.innerHTML = this.darkMode
      ? '<i class="fas fa-sun"></i>'
      : '<i class="fas fa-moon"></i>';
    themeToggle.title = this.darkMode
      ? 'Switch to light mode'
      : 'Switch to dark mode';

    themeToggle.addEventListener('click', () => this.toggleTheme());

    document.body.appendChild(themeToggle);
    this.toggleButton = themeToggle;
  }

  toggleTheme() {
    this.darkMode = !this.darkMode;
    localStorage.setItem('darkMode', this.darkMode);

    if (this.darkMode) {
      document.documentElement.classList.add('dark');
      this.toggleButton.innerHTML = '<i class="fas fa-sun"></i>';
      this.toggleButton.title = 'Switch to light mode';
    } else {
      document.documentElement.classList.remove('dark');
      this.toggleButton.innerHTML = '<i class="fas fa-moon"></i>';
      this.toggleButton.title = 'Switch to dark mode';
    }

    // Trigger a custom event for other components to listen to
    window.dispatchEvent(
      new CustomEvent('themeChanged', {
        detail: { darkMode: this.darkMode },
      }),
    );
  }
}

// Initialize theme manager when DOM is ready
document.addEventListener('DOMContentLoaded', () => {
  new ThemeManager();
});
