import { Layout } from "@/components/Layout";

export function NotFoundPage() {
  return (
    <Layout stamp="404">
      <div className="text-center">
        <h2 className="font-display text-2xl tracking-widest">NO SUCH FILE IN THE CABINET</h2>
        <p className="mt-3 text-sm text-muted-foreground">The page you're looking for doesn't exist.</p>
        <a href="/" className="mt-6 inline-block bg-primary px-4 py-2 text-sm font-bold text-primary-foreground">
          Go to the desk
        </a>
      </div>
    </Layout>
  );
}
