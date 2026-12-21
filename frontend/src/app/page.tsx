
"use client";

import Link from "next/link";

export default function Home() {
  return (
    <main className="min-h-screen bg-slate-50 text-gray-900">
      <nav className="flex items-center justify-between px-6 md:px-12 py-5 bg-white border-b">
        <h1 className="text-2xl font-bold text-blue-600">
          MentorConnect
        </h1>

        <div className="flex items-center gap-3">
          <Link
            href="/login"
            className="border border-blue-600 text-blue-600 px-5 py-2 rounded-lg hover:bg-blue-50"
          >
            Login
          </Link>

          <Link
            href="/signup"
            className="bg-blue-600 text-white px-5 py-2 rounded-lg hover:bg-blue-700"
          >
            Sign Up
          </Link>
        </div>
      </nav>

      <section className="max-w-6xl mx-auto px-6 py-24 text-center">
        <p className="text-blue-600 font-semibold mb-4">
          CONNECT • COLLABORATE • CREATE
        </p>

        <h2 className="text-4xl md:text-6xl font-bold leading-tight mb-6">
          Meet, Learn and Collaborate
          <span className="text-blue-600"> in Real Time</span>
        </h2>

        <p className="text-lg text-gray-600 max-w-2xl mx-auto mb-10">
          A live meeting platform where students and mentors can connect
          through video, audio, screen sharing, chat and collaborative coding.
        </p>

        <div className="flex flex-col sm:flex-row justify-center gap-4">
          <Link
            href="/login"
            className="bg-blue-600 text-white px-8 py-3 rounded-lg font-semibold hover:bg-blue-700"
          >
            Start a Meeting
          </Link>

          <Link
            href="/login"
            className="border border-blue-600 text-blue-600 px-8 py-3 rounded-lg font-semibold hover:bg-blue-50"
          >
            Join a Meeting
          </Link>
        </div>

        <p className="mt-6 text-gray-600">
          New to MentorConnect?{" "}
          <Link
            href="/signup"
            className="text-blue-600 font-semibold hover:underline"
          >
            Create an Account
          </Link>
        </p>
      </section>

      <section className="bg-white py-16 px-6">
        <div className="max-w-6xl mx-auto">
          <h2 className="text-3xl font-bold text-center mb-12">
            Platform Features
          </h2>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
            <div className="p-6 rounded-xl border">
              <h3 className="text-xl font-bold mb-3">Live Video & Audio</h3>
              <p className="text-gray-600">
                Communicate face-to-face with camera and microphone controls.
              </p>
            </div>

            <div className="p-6 rounded-xl border">
              <h3 className="text-xl font-bold mb-3">Screen Sharing</h3>
              <p className="text-gray-600">
                Share your screen and explain concepts during live meetings.
              </p>
            </div>

            <div className="p-6 rounded-xl border">
              <h3 className="text-xl font-bold mb-3">Meeting Chat</h3>
              <p className="text-gray-600">
                Exchange messages with participants during a meeting.
              </p>
            </div>

            <div className="p-6 rounded-xl border">
              <h3 className="text-xl font-bold mb-3">Collaborative Code Editor</h3>
              <p className="text-gray-600">
                Write and discuss code together in a shared coding workspace.
              </p>
            </div>

            <div className="p-6 rounded-xl border">
              <h3 className="text-xl font-bold mb-3">Meeting Access Control</h3>
              <p className="text-gray-600">
                Choose host approval or allow everyone with a valid meeting code.
              </p>
            </div>

            <div className="p-6 rounded-xl border">
              <h3 className="text-xl font-bold mb-3">Host Controls</h3>
              <p className="text-gray-600">
                Manage participants, lock meetings and control access.
              </p>
            </div>
          </div>
        </div>
      </section>

      <footer className="text-center py-6 text-gray-500 border-t">
        © 2026 MentorConnect. All rights reserved.
      </footer>
    </main>
  );
}
