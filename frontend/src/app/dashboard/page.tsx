
"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "../lib/supabase";
import type { User } from "@supabase/supabase-js";

export default function Dashboard() {
  const [user, setUser] = useState<User | null>(null);
  const [role, setRole] = useState("");
  const [fullName, setFullName] = useState("");
  const [loading, setLoading] = useState(true);

  const router = useRouter();

  useEffect(() => {
    async function getProfile() {
      const { data: authData } = await supabase.auth.getUser();

      if (!authData.user) {
        router.push("/login");
        return;
      }

      setUser(authData.user);

      const { data: profile, error } = await supabase
        .from("profiles")
        .select("full_name, role")
        .eq("id", authData.user.id)
        .single();

      if (error || !profile) {
        console.error(error);
        setLoading(false);
        return;
      }

      setFullName(profile.full_name);
      setRole(profile.role);
      setLoading(false);
    }

    getProfile();
  }, [router]);

  async function handleLogout() {
    await supabase.auth.signOut();
    router.push("/login");
  }

  if (loading) {
    return <p className="p-10">Loading dashboard...</p>;
  }

  return (
    <main className="min-h-screen bg-gray-100 p-8">
      <div className="flex justify-between items-center mb-10">
        <h1 className="text-3xl font-bold text-blue-600">
          MentorConnect
        </h1>

        <button
          onClick={handleLogout}
          className="bg-red-600 text-white px-5 py-2 rounded-lg"
        >
          Logout
        </button>
      </div>

      <h2 className="text-3xl font-bold mb-2">
        Welcome, {fullName}!
      </h2>

      <p className="text-gray-600 mb-8">
        Your role: {role}
      </p>

      {role === "student" ? (
        <div className="bg-white p-8 rounded-xl shadow">
          <h3 className="text-2xl font-bold mb-3">
            Student Dashboard
          </h3>
          <p>Find mentors, book sessions and improve your skills.</p>
        </div>
      ) : role === "mentor" ? (
        <div className="bg-white p-8 rounded-xl shadow">
          <h3 className="text-2xl font-bold mb-3">
            Mentor Dashboard
          </h3>
          <p>Manage your profile, students and mentoring sessions.</p>
        </div>
      ) : (
        <p>Profile role not found. Please contact support.</p>
      )}
    </main>
  );
}
