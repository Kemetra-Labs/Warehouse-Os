import { lazy, Suspense, type ReactNode } from 'react'
import { Navigate, Route, Routes } from 'react-router'
import { RouteSkeleton } from './RouteSkeleton'
import { Shell } from './Shell'
import { Adjust } from '../ui/screens/Adjust'
import { Home } from '../ui/screens/Home'
import { ItemCard } from '../ui/screens/ItemCard'
import { ItemEdit } from '../ui/screens/ItemEdit'
import { Categories } from '../ui/screens/Categories'
import { Locations } from '../ui/screens/Locations'
import { Items } from '../ui/screens/Items'
import { More } from '../ui/screens/More'
import { Settings } from '../ui/screens/Settings'
import { isTraining } from '../training/mode'
import { NotInTraining } from '../training/NotInTraining'
import { TrainingScreen } from '../training/TrainingScreen'

// Lazy: keeps SheetJS (xlsx) out of the main bundle until the import screen is opened.
const ImportParity = lazy(() => import('../ui/screens/ImportParity'))
// Lazy: the scanner and the ZXing fallback load only when a receipt is opened.
const ReceiptFlow = lazy(() => import('../ui/screens/ReceiptFlow'))
// Lazy: the issue screen and its sheets load only when a batch is opened.
const IssueFlow = lazy(() => import('../ui/screens/IssueFlow'))
// Lazy: the exports screen (prints, ledger rows, backup) loads only when it is opened.
const Exports = lazy(() => import('../ui/screens/Exports'))
// Lazy: the unsent screen pulls in the Excel exporter only when it is opened.
const Unsent = lazy(() => import('../ui/screens/Unsent'))
const Documents = lazy(() => import('../ui/screens/Documents'))
// Lazy: it holds the scanner.
const SignedPapers = lazy(() => import('../ui/screens/SignedPapersScreen'))
// Lazy: the movements ledger, by its named export.
const Movements = lazy(() =>
  import('../ui/screens/Movements').then((m) => ({ default: m.Movements })),
)

// Lazy: the office reports, each opened a few times a month.
const DayEnd = lazy(() => import('../ui/screens/reports/DayEnd'))
const Monthly = lazy(() => import('../ui/screens/reports/Monthly'))
const MonthEnd = lazy(() => import('../ui/screens/reports/MonthEnd'))
const Handover = lazy(() => import('../ui/screens/reports/Handover'))
const Reorder = lazy(() => import('../ui/screens/reports/Reorder'))
const Expiry = lazy(() => import('../ui/screens/reports/Expiry'))
const Replacement = lazy(() => import('../ui/screens/reports/Replacement'))
const RepAccount = lazy(() => import('../ui/screens/reports/RepAccount'))
const SupplierAccount = lazy(() => import('../ui/screens/reports/SupplierAccount'))
const CompanyDelivery = lazy(() => import('../ui/screens/reports/CompanyDelivery'))
const Missing = lazy(() => import('../ui/screens/reports/Missing'))
const Shortages = lazy(() => import('../ui/screens/reports/Shortages'))
const RepeatedShortages = lazy(() => import('../ui/screens/reports/RepeatedShortages'))
const Stagnant = lazy(() => import('../ui/screens/reports/Stagnant'))
const Prices = lazy(() => import('../ui/screens/reports/Prices'))
const TraceBatch = lazy(() => import('../ui/screens/reports/TraceBatch'))
const ItemStatement = lazy(() => import('../ui/screens/reports/ItemStatement'))
const ItemCards = lazy(() => import('../ui/screens/reports/ItemCards'))

// Lazy: goods going back to a company, now and then.
const SupplierReturns = lazy(() => import('../ui/screens/SupplierReturn'))
const NewSupplierReturn = lazy(() =>
  import('../ui/screens/SupplierReturn').then((m) => ({ default: m.NewSupplierReturn })),
)
const SupplierReturnPage = lazy(() =>
  import('../ui/screens/SupplierReturn').then((m) => ({ default: m.SupplierReturnPage })),
)

// Lazy: pieces lent to another hospital or borrowed from one, now and then.
const Loans = lazy(() => import('../ui/screens/Loans'))
const NewLoan = lazy(() => import('../ui/screens/Loans').then((m) => ({ default: m.NewLoan })))
const LoanPage = lazy(() => import('../ui/screens/Loans').then((m) => ({ default: m.LoanPage })))

const CountSheet = lazy(() => import('../ui/screens/reports/CountSheet'))
// Lazy: the stock count, a few times a year.
const CountStart = lazy(() => import('../ui/screens/count/CountStart'))
const CountFlow = lazy(() => import('../ui/screens/count/CountFlow'))

const LAZY_SCREENS = [
  { path: 'documents', Screen: Documents },
  { path: 'reports/day', Screen: DayEnd },
  { path: 'reports/monthly', Screen: Monthly },
  { path: 'reports/month-end', Screen: MonthEnd },
  { path: 'reports/handover', Screen: Handover },
  { path: 'reports/reorder', Screen: Reorder },
  { path: 'reports/expiry', Screen: Expiry },
  { path: 'reports/replacement', Screen: Replacement },
  { path: 'reports/reps', Screen: RepAccount },
  { path: 'reports/companies', Screen: SupplierAccount },
  { path: 'reports/delivery', Screen: CompanyDelivery },
  { path: 'reports/missing', Screen: Missing },
  { path: 'reports/shortages', Screen: Shortages },
  { path: 'reports/repeated', Screen: RepeatedShortages },
  { path: 'reports/stagnant', Screen: Stagnant },
  { path: 'reports/prices', Screen: Prices },
  { path: 'reports/batch', Screen: TraceBatch },
  { path: 'reports/item/:code', Screen: ItemStatement },
  { path: 'reports/cards', Screen: ItemCards },
  { path: 'reports/count-sheet', Screen: CountSheet },
  { path: 'company-return', Screen: SupplierReturns },
  { path: 'company-return/new', Screen: NewSupplierReturn },
  { path: 'company-return/:id', Screen: SupplierReturnPage },
  { path: 'signed', Screen: SignedPapers },
  { path: 'loans', Screen: Loans },
  { path: 'loans/new', Screen: NewLoan },
  { path: 'loans/:id', Screen: LoanPage },
  { path: 'count', Screen: CountStart },
  { path: 'count/:id', Screen: CountFlow },
]

/** A lazy screen behind the loading skeleton. */
function Loading({ children }: { readonly children: ReactNode }) {
  return <Suspense fallback={<RouteSkeleton />}>{children}</Suspense>
}

export interface AppRoutesProps {
  /** The data has not arrived yet: the shell shows the shape of a screen, never an empty store. */
  readonly loading?: boolean
  /** Live updates stopped after loading. */
  readonly stale?: boolean
  /** The server has answered, not only this device's copy: until then nothing is called synced. */
  readonly confirmed: boolean
}

export function AppRoutes({ loading = false, stale = false, confirmed }: AppRoutesProps) {
  return (
    <Routes>
      <Route element={<Shell loading={loading} stale={stale} confirmed={confirmed} />}>
        <Route index element={<Home />} />
        {/* Not lazy: the items, the card and the form must open offline without a new chunk. */}
        <Route path="items" element={<Items />} />
        <Route path="items/new" element={<ItemEdit />} />
        <Route path="items/categories" element={<Categories />} />
        <Route path="items/locations" element={<Locations />} />
        <Route path="items/:code" element={<ItemCard />} />
        <Route path="items/:code/edit" element={<ItemEdit />} />
        <Route path="items/:code/adjust" element={<Adjust />} />
        <Route path="settings" element={<Settings />} />
        <Route path="more" element={<More />} />
        <Route path="training" element={<TrainingScreen />} />
        <Route
          path="movements"
          element={
            <Loading>
              <Movements />
            </Loading>
          }
        />
        {/* The reports are listed on the More screen. */}
        <Route path="reports" element={<Navigate to="/more" replace />} />
        {LAZY_SCREENS.map(({ path, Screen }) => (
          <Route
            key={path}
            path={path}
            element={
              <Loading>
                <Screen />
              </Loading>
            }
          />
        ))}
        <Route
          path="exports"
          element={
            <Loading>
              <Exports />
            </Loading>
          }
        />
        <Route
          path="import"
          element={
            isTraining() ? (
              <NotInTraining title="الاستيراد" />
            ) : (
              <Loading>
                <ImportParity />
              </Loading>
            )
          }
        />
        <Route
          path="receive/:id?"
          element={
            <Loading>
              <ReceiptFlow />
            </Loading>
          }
        />
        <Route
          path="issue/:id?"
          element={
            <Loading>
              <IssueFlow />
            </Loading>
          }
        />
        <Route
          path="unsent"
          element={
            <Loading>
              <Unsent />
            </Loading>
          }
        />
        <Route path="*" element={<Home />} />
      </Route>
    </Routes>
  )
}
