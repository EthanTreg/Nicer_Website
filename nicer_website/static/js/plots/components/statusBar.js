/**
 * Status Bar Module - Manages loading states and operations status
 * Replaces individual loading indicators to prevent page layout shifts
 */

let statusBarInstance = null;

export class StatusBar {
  constructor() {
    this.operations = new Map();
    this.container = null;
    this.init();
  }

  static getInstance() {
    if (!statusBarInstance) {
      statusBarInstance = new StatusBar();
    }
    return statusBarInstance;
  }

  init() {
    this.createStatusBar();
  }

  createStatusBar() {
    if (this.container) return;

    this.container = $('<div>', {
      id: 'global-status-bar',
      class: 'status-bar'
    });

    $('body').append(this.container);
  }

  startOperation(id, message) {
    this.operations.set(id, {
      id,
      message,
      status: 'loading',
      startTime: Date.now()
    });
    this.updateDisplay();
    this.show();
  }

  completeOperation(id, successMessage = null) {
    const operation = this.operations.get(id);
    if (!operation) return;

    operation.status = 'completed';
    operation.endTime = Date.now();
    if (successMessage) {
      operation.message = successMessage;
    }

    this.updateDisplay();

    // Auto-remove completed operations after 2 seconds
    setTimeout(() => {
      this.removeOperation(id);
    }, 2000);
  }

  errorOperation(id, errorMessage = null) {
    const operation = this.operations.get(id);
    if (!operation) return;

    operation.status = 'error';
    operation.endTime = Date.now();
    if (errorMessage) {
      operation.message = errorMessage;
    }

    this.updateDisplay();

    // Auto-remove error operations after 4 seconds
    setTimeout(() => {
      this.removeOperation(id);
    }, 4000);
  }

  removeOperation(id) {
    const operation = this.operations.get(id);
    if (!operation) return;

    // Add removing animation to the operation element
    const operationEl = this.container.find(`[data-operation-id="${id}"]`);
    if (operationEl.length) {
      operationEl.addClass('is-removing');
      
      // Remove after animation completes
      setTimeout(() => {
        this.operations.delete(id);
        this.updateDisplay();

        // Hide status bar if no operations remain
        if (this.operations.size === 0) {
          this.hide();
        }
      }, 300);
    } else {
      // Fallback if element not found
      this.operations.delete(id);
      this.updateDisplay();
      
      if (this.operations.size === 0) {
        this.hide();
      }
    }
  }

  updateDisplay() {
    if (!this.container) return;

    // Remove operations that are not in the removing state
    this.container.find('.status-bar__operation:not(.is-removing)').remove();

    // Add current operations
    this.operations.forEach(operation => {
      const operationEl = this.createOperationElement(operation);
      this.container.append(operationEl);
    });
  }

  createOperationElement(operation) {
    const element = $('<div>', {
      class: `status-bar__operation status-bar__operation--${operation.status}`,
      'data-operation-id': operation.id
    });

    let icon;
    switch (operation.status) {
      case 'loading':
        icon = $('<div>', { class: 'status-bar__spinner' });
        break;
      case 'completed':
        icon = $('<div>', { 
          class: 'status-bar__icon status-bar__icon--success',
          html: '✓'
        });
        break;
      case 'error':
        icon = $('<div>', { 
          class: 'status-bar__icon status-bar__icon--error',
          html: '✗'
        });
        break;
    }

    const message = $('<div>', {
      class: 'status-bar__message',
      text: operation.message
    });

    // Add close button for manual dismissal
    const closeButton = $('<button>', {
      class: 'status-bar__close',
      html: '×',
      title: 'Dismiss'
    });

    closeButton.on('click', (e) => {
      e.stopPropagation();
      this.removeOperation(operation.id);
    });

    element.append(icon, message, closeButton);
    return element;
  }

  show() {
    if (!this.container) return;
    
    this.container.addClass('is-visible');
  }

  hide() {
    if (!this.container) return;
    
    this.container.removeClass('is-visible');
  }

  clear() {
    this.operations.clear();
    this.updateDisplay();
    this.hide();
  }

  completeOperationsByPattern(pattern) {
    let completed = 0;
    this.operations.forEach((operation, id) => {
      if (id.includes(pattern) && operation.status === 'loading') {
        operation.status = 'completed';
        operation.endTime = Date.now();
        completed++;
        
        // Auto-remove completed operations after 2 seconds
        setTimeout(() => {
          this.removeOperation(id);
        }, 2000);
      }
    });
    if (completed > 0) {
      this.updateDisplay();
    }
    return completed;
  }

  clearOperationsByPattern(pattern) {
    let cleared = 0;
    this.operations.forEach((operation, id) => {
      if (id.includes(pattern)) {
        cleared++;
        this.removeOperation(id);
      }
    });
    return cleared;
  }

  updateOperationMessage(id, newMessage) {
    const operation = this.operations.get(id);
    if (operation && operation.status === 'loading') {
      operation.message = newMessage;
      this.updateDisplay();
      return true;
    }
    return false;
  }

  hasActiveOperations() {
    return Array.from(this.operations.values()).some(op => op.status === 'loading');
  }
}

// Export convenience functions
export function startOperation(id, message) {
  return StatusBar.getInstance().startOperation(id, message);
}

export function completeOperation(id, successMessage = null) {
  return StatusBar.getInstance().completeOperation(id, successMessage);
}

export function errorOperation(id, errorMessage = null) {
  return StatusBar.getInstance().errorOperation(id, errorMessage);
}

export function removeOperation(id) {
  return StatusBar.getInstance().removeOperation(id);
}

export function clearAllOperations() {
  return StatusBar.getInstance().clear();
}

export function completeOperationsByPattern(pattern) {
  return StatusBar.getInstance().completeOperationsByPattern(pattern);
}

export function clearOperationsByPattern(pattern) {
  return StatusBar.getInstance().clearOperationsByPattern(pattern);
}

export function updateOperationMessage(id, newMessage) {
  return StatusBar.getInstance().updateOperationMessage(id, newMessage);
}

export function hasActiveOperations() {
  return StatusBar.getInstance().hasActiveOperations();
}
