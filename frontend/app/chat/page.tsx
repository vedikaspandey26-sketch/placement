import ChatMentor from "@/components/ChatMentor";
import { ProtectedRoute } from "@/components/ProtectedRoute";

export default function ChatPage() {
  return (
    <ProtectedRoute>
      <main className="section-container py-10">
        <div className="mb-8">
          <p className="text-sm font-medium text-accent-secondary">AI Mentor</p>
          <h1 className="mt-1 text-3xl font-semibold tracking-tight text-text-primary">Your placement mentor</h1>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-text-secondary">
            Ask questions, get plan adjustments, add target companies, or launch a mock interview with full context from your profile.
          </p>
        </div>

        <ChatMentor />
      </main>
    </ProtectedRoute>
  );
}
