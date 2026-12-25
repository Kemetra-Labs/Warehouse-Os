import { BrowserRouter } from 'react-router'
import { isOwner } from '../data/auth'
import { DataProvider, useData } from '../data/DataProvider'
import { InvoicePagesProvider } from '../data/InvoicePagesProvider'
import { KitsProvider } from '../data/KitsProvider'
import { SettlementsProvider } from '../data/SettlementsProvider'
import { OrdersProvider } from '../data/OrdersProvider'
import { ParityWeeksProvider } from '../data/ParityWeeksProvider'
import { PastOrdersProvider } from '../data/PastOrdersProvider'
import { PhotosProvider } from '../data/PhotosProvider'
import { SignedPagesProvider } from '../data/SignedPagesProvider'
import { missingFirebaseConfig } from '../data/firebase'
import { AccessDenied } from '../ui/screens/AccessDenied'
import { ConfigError } from '../ui/screens/ConfigError'
import { SignIn } from '../ui/screens/SignIn'
import { StatusScreen } from '../ui/screens/StatusScreen'
import { AuthProvider, useAuth } from './AuthProvider'
import { BackupFolderProvider } from './BackupFolderProvider'
import { AppRoutes } from './routes'
import { UpdatePrompt } from './UpdatePrompt'

function DataGate() {
  const { status, error, stale, serverConfirmed } = useData()
  const { signOut } = useAuth()
  if (status === 'denied') return <AccessDenied onSignOut={signOut} />
  if (status === 'error') {
    return <StatusScreen alert title="تعذّر تحميل البيانات" message={error?.message ?? ''} />
  }
  return <AppRoutes loading={status === 'loading'} stale={stale} confirmed={serverConfirmed} />
}

function AuthGate() {
  const { state, busy, error, signIn, signOut } = useAuth()
  if (state.status === 'loading') {
    return <StatusScreen title="مخزن الشرائح والمسامير" message="جاري التحميل..." />
  }
  if (state.status === 'signedOut') return <SignIn onSignIn={signIn} busy={busy} error={error} />
  if (!isOwner(state.user)) return <AccessDenied onSignOut={signOut} />
  return (
    <DataProvider>
      <PhotosProvider>
        <OrdersProvider>
          <PastOrdersProvider>
            <KitsProvider>
              <SettlementsProvider>
                <InvoicePagesProvider>
                  <SignedPagesProvider>
                    <ParityWeeksProvider>
                      <BackupFolderProvider>
                        <DataGate />
                      </BackupFolderProvider>
                    </ParityWeeksProvider>
                  </SignedPagesProvider>
                </InvoicePagesProvider>
              </SettlementsProvider>
            </KitsProvider>
          </PastOrdersProvider>
        </OrdersProvider>
      </PhotosProvider>
    </DataProvider>
  )
}

export function App() {
  const missing = missingFirebaseConfig()
  return (
    <>
      {missing.length > 0 ? (
        <ConfigError missing={missing} />
      ) : (
        <AuthProvider>
          <BrowserRouter>
            <AuthGate />
          </BrowserRouter>
        </AuthProvider>
      )}
      <UpdatePrompt />
    </>
  )
}
