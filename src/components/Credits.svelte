<script lang="ts">
  const LIBRARIES = [
    { name: 'Svelte', url: 'https://svelte.dev', role: 'interface', license: 'MIT' },
    { name: 'daisyUI', url: 'https://daisyui.com', role: 'components', license: 'MIT' },
    { name: 'Tailwind CSS', url: 'https://tailwindcss.com', role: 'styles', license: 'MIT' },
    { name: 'three.js', url: 'https://threejs.org', role: '3D view', license: 'MIT' },
    {
      name: 'Cloudflare Speedtest',
      url: 'https://github.com/cloudflare/speedtest',
      role: 'speed tests',
      license: 'MIT',
    },
    {
      name: 'idb',
      url: 'https://github.com/jakearchibald/idb',
      role: 'storage in the browser',
      license: 'ISC',
    },
  ]
</script>

<section class="card card-border bg-base-100">
  <div class="card-body max-w-3xl">
    <h2 class="card-title">Your data</h2>
    <p class="text-base">
      Your plan and results stay in this browser. Speed tests exchange data with Cloudflare’s
      servers, which see your IP address.
    </p>
  </div>
</section>

<section class="card card-border bg-base-100">
  <div class="card-body max-w-3xl">
    <h2 class="card-title">Credits</h2>
    <p class="text-base">Wi-Fi Mapper is built with these open-source libraries:</p>
    <ul class="grid gap-2 text-base">
      {#each LIBRARIES as { name, url, role, license } (name)}
        <li>
          <a class="link" href={url} target="_blank" rel="noreferrer">{name}</a>
          <span class="muted">{role}, {license} licence</span>
        </li>
      {/each}
    </ul>
  </div>
</section>
