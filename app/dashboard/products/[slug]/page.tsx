import { PlaceholderPage } from "@/components/dashboard/placeholder-page";

type ProductPageProps = {
  params: Promise<{
    slug: string;
  }>;
};

function formatProductName(slug: string) {
  return slug
    .split("-")
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

export default async function ProductPage({ params }: ProductPageProps) {
  const { slug } = await params;

  return (
    <PlaceholderPage
      title={formatProductName(slug) || "Product"}
      description="This protected route is reserved for future product-specific surfaces."
      nextStep="Product activation and configuration workflows will be added in a later slice. This placeholder does not activate products, collect configuration, or simulate product behavior."
      secondaryHref="/products/international"
      secondaryLabel="International payments"
    />
  );
}
