<!--
	A table of jobs (the jobs list, the status page's failed jobs, a source's recent jobs): what
	each works on, where it stands and its last error. Each job's ID links its page. `label` names the table for screen readers; the source
	column is left out where every job is the same source's.
-->
<script lang="ts">
	import { resolve } from '$app/paths';

	import type { Job } from '#lib/api/api.gen.ts';
	import { jobErrorText, jobKindLabels, jobStateLabels, jobTargetText } from '#lib/ops/format.ts';
	import When from '#lib/ops/When.svelte';

	let { jobs, label, showSource = true }: { jobs: Job[]; label: string; showSource?: boolean } = $props();
</script>

<div class="table-scroll">
	<table class="data" aria-label={label}>
		<thead>
			<tr>
				<th scope="col">Job</th>
				<th scope="col">Kind</th>
				<th scope="col">Target</th>
				{#if showSource}
					<th scope="col">Source</th>
				{/if}
				<th scope="col">State</th>
				<th scope="col">Attempts</th>
				<th scope="col">Created</th>
				<th scope="col">Finished</th>
				<th scope="col">Last error</th>
			</tr>
		</thead>
		<tbody>
			{#each jobs as j (j.id)}
				<tr>
					<td class="number"><a href={resolve('/(app)/jobs/[id=id]', { id: j.id })}>{j.id}</a></td>
					<td class="nowrap">{jobKindLabels[j.kind]}</td>
					<td class="nowrap">{jobTargetText(j)}</td>
					{#if showSource}
						<td>
							{#if j.source_id === undefined}
								None
							{:else}
								<a href={resolve('/(app)/sources/[id=id]', { id: j.source_id })}>Source {j.source_id}</a>
							{/if}
						</td>
					{/if}
					<td>
						{jobStateLabels[j.state]}
						{#if j.state === 'queued' && j.not_before_at !== undefined}
							<span class="muted">(next try <When at={j.not_before_at} />)</span>
						{/if}
					</td>
					<td class="nowrap">{j.attempts} of {j.max_attempts}</td>
					<td class="nowrap"><When at={j.created_at} none="" /></td>
					<td class="nowrap"><When at={j.finished_at} none="" /></td>
					<td class="error-text">{jobErrorText(j.last_error_code, j.last_error_detail)}</td>
				</tr>
			{/each}
		</tbody>
	</table>
</div>

<style>
	.nowrap {
		white-space: nowrap;
	}

	.muted {
		color: var(--color-muted);
	}

	.error-text {
		overflow-wrap: anywhere;
		min-width: 12rem;
	}
</style>
