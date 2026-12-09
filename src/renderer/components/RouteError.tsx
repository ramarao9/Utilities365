import { isRouteErrorResponse, useNavigate, useRouteError } from 'react-router'
import { Alert } from './ui/Alert'
import { Button } from './ui/Button'

export function RouteError() {
  const error = useRouteError()
  const navigate = useNavigate()
  const message = isRouteErrorResponse(error)
    ? `${error.status} ${error.statusText}`
    : error instanceof Error
      ? error.message
      : 'Unknown error'

  return (
    <div className="mx-auto max-w-xl space-y-4 p-8">
      <Alert tone="error" title="Something went wrong">
        {message}
      </Alert>
      <Button variant="secondary" onClick={() => navigate('/home')}>
        Back to Home
      </Button>
    </div>
  )
}
