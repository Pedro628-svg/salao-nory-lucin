import { Route, Routes } from "react-router-dom";
import { BrandHeader } from "./BrandHeader";
import { OperatorView } from "./OperatorView";
import { Dashboard } from "./Dashboard";

export default function App() {
  return (
    <Routes>
      <Route
        path="/"
        element={
          <div className="layout">
            <header className="topbar">
              <BrandHeader />
            </header>
            <OperatorView />
          </div>
        }
      />
      <Route path="/dashboard" element={<Dashboard />} />
    </Routes>
  );
}
