import PublicMenuPage, { generateMetadata as generatePublicMenuMetadata } from "../../[menuSlug]/page";

type Params = { restaurantSlug: string; catalogSlug: string };
type Search = { table?: string | string[]; skipTable?: string | string[]; lang?: string | string[]; display?: string | string[]; src?: string | string[] };
type Props = { params: Promise<Params>; searchParams: Promise<Search> };

async function catalogProps({ params, searchParams }: Props) {
  const [{ restaurantSlug, catalogSlug }, query] = await Promise.all([params, searchParams]);
  return {
    params: Promise.resolve({ restaurantSlug, menuSlug: "main" }),
    searchParams: Promise.resolve({ ...query, menu: catalogSlug }),
  };
}

export async function generateMetadata(props: Props) {
  return generatePublicMenuMetadata(await catalogProps(props));
}

export default async function PublicNamedMenuPage(props: Props) {
  return PublicMenuPage(await catalogProps(props));
}
