import 'react';

// Every browser can choose folders with this, but React's types don't know it.
declare module 'react' {
  interface InputHTMLAttributes<T> {
    webkitdirectory?: string;
  }
}
