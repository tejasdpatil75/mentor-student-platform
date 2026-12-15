
"use client";

import { useEffect, useState } from "react";
import type { User } from "@supabase/supabase-js";
import { supabase } from "./lib/supabase";

export default function Home() {
 const [user, setUser] = useState<User | null>(null);

  useEffect(() => {
    async function getUser() {
      const { data } = await supabase.auth.getUser();
      setUser(data.user);
    }

    getUser();

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      setUser(session?.user ?? null);
    });

    return () => subscription.unsubscribe();
  }, []);

  async function handleLogout() {
    const { error } = await supabase.auth.signOut();

    if (error) {
      alert(error.message);
    } else {
      window.location.href = "/";
    }
  }

  return (
    <div className="min-h-screen bg-white text-gray-900">
      {/* Navbar */}
      <nav className="flex items-center justify-between px-10 py-5 border-b">
        <h1 className="text-2xl font-bold text-blue-600">
          MentorConnect
        </h1>

        <div className="flex gap-8 items-center">
          <a href="#features" className="hover:text-blue-600">
            Features
          </a>

          <a href="#about" className="hover:text-blue-600">
            About
          </a>

          {user ? (
            <>
              <span className="text-sm text-gray-600">
                {user.email}
              </span>

              <button
                onClick={handleLogout}
                className="px-5 py-2 rounded-lg bg-red-600 text-white hover:bg-red-700"
              >
                Logout
              </button>
            </>
          ) : (
            <>
              <a
                href="/login"
                className="px-5 py-2 rounded-lg border border-blue-600 text-blue-600"
              >
                Login
              </a>

              <a
                href="/signup"
                className="px-5 py-2 rounded-lg bg-blue-600 text-white"
              >
                Get Started
              </a>
            </>
          )}
        </div>
      </nav>

      {/* Hero Section */}
      <section className="flex flex-col items-center text-center px-6 py-32 bg-blue-50">
        <h2 className="text-5xl font-bold max-w-3xl leading-tight">
          Learn, Build and Grow with
          <span className="text-blue-600"> Expert Mentors</span>
        </h2>

        <p className="mt-6 text-lg text-gray-600 max-w-2xl">
          Connect with experienced mentors, improve your coding skills,
          work on real projects and build your future.
        </p>

        <div className="flex gap-4 mt-8">
          <a
            href="/signup"
            className="bg-blue-600 text-white px-7 py-3 rounded-lg hover:bg-blue-700"
          >
            Find a Mentor
          </a>

          <a
            href="/signup"
            className="border border-blue-600 text-blue-600 px-7 py-3 rounded-lg hover:bg-blue-100"
          >
            Become a Mentor
          </a>
        </div>
      </section>

      {/* Features */}
      <section id="features" className="px-10 py-20">
        <h2 className="text-3xl font-bold text-center">
          What We Offer
        </h2>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-8 mt-12">
          <div className="p-8 border rounded-xl">
            <h3 className="text-xl font-bold mb-3">
              1-on-1 Mentorship
            </h3>
            <p className="text-gray-600">
              Get personalized guidance from experienced developers.
            </p>
          </div>

          <div className="p-8 border rounded-xl">
            <h3 className="text-xl font-bold mb-3">
              Live Coding
            </h3>
            <p className="text-gray-600">
              Practice coding together using a collaborative code editor.
            </p>
          </div>

          <div className="p-8 border rounded-xl">
            <h3 className="text-xl font-bold mb-3">
              Video Sessions
            </h3>
            <p className="text-gray-600">
              Communicate with mentors through live video sessions.
            </p>
          </div>
        </div>
      </section>

      {/* Footer */}
      <footer className="bg-gray-900 text-white text-center py-6">
        © 2026 MentorConnect. All rights reserved.
      </footer>
    </div>
  );
}
