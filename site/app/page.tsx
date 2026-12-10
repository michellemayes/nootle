import { CurrentHome } from "@/components/home/CurrentHome";

/** The proxy rewrites `/` to /home/[code]; this only renders if it doesn't. */
export default function Home() {
  return <CurrentHome />;
}
