import { ProspectingTool } from "./_components/prospecting-tool";

export const metadata = {
  title: "GM Prospecting · webdevarif",
};

export default function GMProspectingPage() {
  return (
    <div className="mx-auto w-full max-w-[1320px] px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
      <header>
        <h1 className="mt-3 text-4xl font-semibold tracking-tight sm:text-5xl">
          Find local leads, run audits.
        </h1>
        <p className="text-comment mt-2">
          Pull real businesses from Google Maps · score gaps · save prospects
        </p>
      </header>

      <div className="mt-10">
        <ProspectingTool />
      </div>
    </div>
  );
}
