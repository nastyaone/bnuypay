<script lang="ts">
  import { embedMeta } from "#lib/embed";
  import { themes } from "#lib/pay";
  import Payment from "#lib/Payment.svelte";
  import type { PageProps } from "./$types";
  let { data }: PageProps = $props();
  const p = $derived(data.profile);
  const url = $derived(data.origin + "/" + p.slug);
  const meta = $derived(embedMeta(p));
  const version = $derived("?v=4-" + encodeURIComponent(p.version));
</script>

<svelte:head>
  <title>{meta.pageTitle}</title>
  <meta name="description" content={meta.metaDescription} />
  <link rel="canonical" href={url} />
  <link
    rel="alternate"
    type="application/json+oembed"
    href={url + "/oembed.json" + version}
    title={meta.title}
  />
  <meta name="theme-color" content={themes[p.theme][0]} />
  <meta property="og:type" content="website" />
  <meta property="og:site_name" content={meta.siteName} />
  <meta property="og:url" content={url} />
  <meta property="og:title" content={meta.title} />
  <meta property="og:description" content={meta.description} />
  <meta property="og:image" content={url + "/share/og.png" + version} />
  <meta property="og:image:type" content="image/png" />
  <meta property="og:image:width" content="1200" />
  <meta property="og:image:height" content="630" />
  <meta property="og:image:alt" content={meta.alt} />
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content={meta.title} />
  <meta name="twitter:description" content={meta.description} />
  <meta name="twitter:image" content={url + "/share/x.png" + version} />
  <meta name="twitter:image:alt" content={meta.alt} />
</svelte:head>
<Payment {p} />
