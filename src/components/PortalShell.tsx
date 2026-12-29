"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Activity,
  BarChart3,
  ClipboardList,
  FileText,
  History,
  Keyboard,
  LayoutDashboard,
  LogOut,
  Mouse,
  Settings,
  User,
  UserPlus,
  Users,
} from "lucide-react";
import type { ReactNode } from "react";

interface PortalShellProps {
  portal: "patient" | "doctor";
  userName: string;
  userMeta: string;
  demoMode: boolean;
  children: ReactNode;
}

export function PortalShell({
  portal,
  userName,
  userMeta,
  demoMode,
  children,
}: PortalShellProps) {
  const pathname = usePathname();
  const router = useRouter();

  const patientLinks = [
    { href: "/patient/dashboard", label: "Dashboard", icon: LayoutDashboard },
    { href: "/patient/mouse", label: "Mouse Rehabilitation", icon: Mouse },
    { href: "/patient/keyboard", label: "Keyboard Rehabilitation", icon: Keyboard },
    { href: "/patient/progress", label: "My Progress", icon: BarChart3 },
    { href: "/patient/history", label: "Session History", icon: History },
    { href: "/patient/profile", label: "My Profile", icon: User },
  ];

  const doctorLinks = [
    { href: "/doctor/dashboard", label: "Dashboard", icon: LayoutDashboard },
    { href: "/doctor/patients", label: "All Patients", icon: Users },
    { href: "/doctor/patients/new", label: "Add Patient", icon: UserPlus },
    { href: "/doctor/records", label: "Patient Records", icon: ClipboardList },
    { href: "/doctor/reports", label: "Reports", icon: FileText },
    { href: "/doctor/settings", label: "Settings", icon: Settings },
  ];

  const links = portal === "doctor" ? doctorLinks : patientLinks;

  async function switchDemoPortal() {
    const nextRole = portal === "doctor" ? "patient" : "doctor";
    await fetch("/api/demo/role", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ role: nextRole }),
    });
    router.push(
      nextRole === "doctor" ? "/doctor/dashboard" : "/patient/dashboard"
    );
    router.refresh();
  }

  return (
    <div className="portal-layout">
      <aside className="portal-sidebar">
        <div className="brand-box">
          <div className="brand-icon">
            <Activity size={18} />
          </div>
          <div>
            <div className="brand-title">NeuroRecover Clinic</div>
            <div className="brand-sub">
              {portal === "doctor" ? "Clinic & Doctor Portal" : "Patient Portal"}
            </div>
          </div>
        </div>

        <nav className="side-nav" aria-label="Portal navigation">
          {links.map((item) => {
            const Icon = item.icon;
            const active =
              pathname === item.href ||
              (item.href !== "/doctor/patients" &&
                item.href !== "/patient/dashboard" &&
                pathname.startsWith(item.href + "/"));
            return (
              <Link
                key={item.href}
                href={item.href}
                className={active ? "nav-item active" : "nav-item"}
              >
                <Icon size={17} />
                <span>{item.label}</span>
              </Link>
            );
          })}
        </nav>

        <div className="side-footer">
          <div className="user-badge-box">
            <strong>{userName}</strong>
            <span>{userMeta}</span>
          </div>

          {demoMode && (
            <button
              type="button"
              className="btn btn-secondary"
              style={{ width: "100%", fontSize: "0.82rem" }}
              onClick={switchDemoPortal}
            >
              Switch to {portal === "doctor" ? "Patient" : "Doctor"} Portal
            </button>
          )}

          <form action="/auth/signout" method="post">
            <button type="submit" className="nav-item">
              <LogOut size={17} />
              <span>Logout</span>
            </button>
          </form>
        </div>
      </aside>

      <main className="portal-main">{children}</main>
    </div>
  );
}
