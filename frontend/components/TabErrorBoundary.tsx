"use client";

import { Component, type ReactNode } from "react";

// Error boundary around a single game tab: a crash in one tab (bad WebGL
// state, a corrupt profile field, a render bug) shows a retry card for
// that tab instead of taking down the whole shell.
interface TabErrorBoundaryProps {
  tabName: string;
  children: ReactNode;
}

interface TabErrorBoundaryState {
  error: Error | null;
}

export class TabErrorBoundary extends Component<TabErrorBoundaryProps, TabErrorBoundaryState> {
  state: TabErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): TabErrorBoundaryState {
    return { error };
  }

  componentDidCatch(error: Error) {
    // eslint-disable-next-line no-console
    console.error(`[Checkmate3D] ${this.props.tabName} tab crashed:`, error);
  }

  render() {
    if (this.state.error) {
      return (
        <div className="clash-loading-card" role="alert">
          <p>{this.props.tabName} crashed.</p>
          <p className="text-muted">{this.state.error.message || "Something went wrong in this tab."}</p>
          <button type="button" className="btn-primary-sm" onClick={() => this.setState({ error: null })}>
            Retry {this.props.tabName}
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}
