import { createBrowserRouter, RouterProvider } from 'react-router'
import { createAppRoutes } from './app-routes'

const router = createBrowserRouter(createAppRoutes())

export default function AppRouter() {
  return <RouterProvider router={router} />
}
