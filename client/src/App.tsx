import { BrowserRouter, Route, Routes } from "react-router";
import { AppShell } from "./components/layout/AppShell";
import { ComingSoonPage } from "./pages/ComingSoonPage";
import { ProductsPage } from "./pages/ProductsPage";

export function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route element={<AppShell />}>
          <Route index element={<ProductsPage />} />
          <Route
            path="upload"
            element={<ComingSoonPage title="Add a product" hint="Here you will upload a product file and photos." builtIn="Phase 2" />}
          />
          <Route
            path="waiting"
            element={<ComingSoonPage title="Waiting for you" hint="Here you will confirm product pages and images." builtIn="Phase 2" />}
          />
          <Route
            path="activity"
            element={<ComingSoonPage title="Activity" hint="Here you will see every product moving through its steps." builtIn="Phase 2" />}
          />
          <Route
            path="plan"
            element={<ComingSoonPage title="Plan and usage" hint="Here you will see how much of your monthly plan is used." builtIn="Phase 2" />}
          />
          <Route
            path="settings"
            element={<ComingSoonPage title="Settings" hint="Here you will connect Odoo and WooCommerce and set your brand details." builtIn="Phase 2" />}
          />
          <Route path="*" element={<ComingSoonPage title="Page not found" hint="This address does not match a screen." builtIn="no phase" />} />
        </Route>
      </Routes>
    </BrowserRouter>
  );
}
