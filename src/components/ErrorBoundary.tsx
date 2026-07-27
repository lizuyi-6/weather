import { Component } from 'react'
import type { ErrorInfo, ReactNode } from 'react'

interface ErrorBoundaryProps {
  children: ReactNode
}

interface ErrorBoundaryState {
  hasError: boolean
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false }

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true }
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo): void {
    console.error('WeatherOps render failure', {
      message: error.message,
      componentStack: errorInfo.componentStack,
    })
  }

  render(): ReactNode {
    if (this.state.hasError) {
      return (
        <main className="fatal-error" role="alert">
          <span>WEATHEROPS / RECOVERY</span>
          <h1>工作台未能安全呈现</h1>
          <p>当前页面不会继续展示可能失效的气象结论。请刷新页面并重新确认任务参数。</p>
          <button onClick={() => window.location.reload()} type="button">刷新并重新开始</button>
        </main>
      )
    }

    return this.props.children
  }
}
