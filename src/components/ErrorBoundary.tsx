import { Component, type ReactNode } from 'react'
import { REPORT } from '../lib/repo'

// A part of the app that couldn't be fetched, rather than a mistake in it. Each browser words it its own way.
const LOADING = /dynamically imported module|importing a module script|module script failed|preload CSS/i

const button = 'inline-flex min-h-11 items-center rounded-xl px-4 font-semibold'

// If a page throws while rendering, show something better than a blank screen. path: around the pages,
// so going to another one clears it.
export class ErrorBoundary extends Component<{ children: ReactNode; path?: string }, { error: Error | null }> {
  state = { error: null as Error | null }

  static getDerivedStateFromError(error: Error) {
    return { error }
  }

  componentDidUpdate(before: { path?: string }) {
    if (this.state.error && before.path !== this.props.path) this.setState({ error: null })
  }

  render() {
    const { error } = this.state
    if (!error) return this.props.children
    const loading = LOADING.test(error.message)
    return (
      <div role="alert" className="flex min-h-[70vh] flex-col items-center justify-center gap-3 p-6 text-center">
        <p className="text-lg font-semibold">{loading ? 'Couldn’t load this page' : 'Something broke on this page'}</p>
        <p className="max-w-sm text-sm text-stone-500">{loading ? 'Check your connection and try again.' : error.message}</p>
        <div className="mt-2 flex gap-2">
          {/* a failed import stays failed until the page is loaded again */}
          <button
            type="button"
            onClick={() => location.reload()}
            className={`${button} bg-stone-900 text-white dark:bg-accent dark:text-accent-fg`}
          >
            Try again
          </button>
          {!loading && (
            <a href={REPORT} target="_blank" rel="noopener noreferrer" className={`${button} bg-stone-200 dark:bg-stone-800`}>
              Report a problem
            </a>
          )}
        </div>
      </div>
    )
  }
}
