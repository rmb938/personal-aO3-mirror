package e2eseed

import (
	"context"
	"log/slog"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/rmb938/personal-aO3-mirror/internal/controllers"
	"github.com/rmb938/personal-aO3-mirror/internal/dirs/dirstest"
	"github.com/rmb938/personal-aO3-mirror/internal/model"
	"github.com/rmb938/personal-aO3-mirror/internal/store"
	"github.com/rmb938/personal-aO3-mirror/internal/web/api/dto"
)

func testDirs(t *testing.T) (Dirs, string) {
	t.Helper()
	data := filepath.Join(t.TempDir(), "data")
	return Dirs{Data: dirstest.At(t, data, 0o700), Images: "images", Accounts: "api"}, data
}

func TestSeed(t *testing.T) {
	ctx := context.Background()
	dirs, _ := testDirs(t)
	seeded, err := Seed(ctx, dirs, slog.New(slog.DiscardHandler))
	require.NoError(t, err)
	require.Len(t, seeded.Accounts, len(Accounts))
	secrets := map[string]bool{}
	for _, key := range Accounts {
		acc := seeded.Accounts[key]
		assert.Equal(t, Username(key), acc.Username)
		assert.Len(t, acc.RecoveryCodes, 10, key)
		secrets[acc.TOTPSecret] = true
	}
	assert.Len(t, secrets, len(Accounts), "each account has its own TOTP secret")
	assert.Len(t, seeded.Works, 4)

	// The links have the API's invite link format, after api.public_url.
	link := regexp.MustCompile(`\A` + dto.InviteURL("").VerbatimPattern() + `\z`)
	assert.Len(t, seeded.Links, len(signups)+len(resets))
	for key, path := range seeded.Links {
		assert.True(t, link.MatchString("http://127.0.0.1:8080"+path), "%s: %s", key, path)
	}
	for key, scope := range resets {
		assert.True(t, strings.HasSuffix(seeded.Links[key], "&scope="+string(scope)), key)
	}

	st, err := store.Open(ctx, dirs.Data, store.Options{})
	require.NoError(t, err)
	t.Cleanup(func() { require.NoError(t, st.Close()) })
	require.NoError(t, st.InReadTx(ctx, func(ctx context.Context, tx *store.ReadTx) error {
		chs, err := tx.WorkChapters(ctx, WorkChaptered)
		require.NoError(t, err)
		assert.Len(t, chs, 3)
		imgs, err := tx.WorkImages(ctx, WorkChaptered)
		require.NoError(t, err)
		statuses := map[string]int{}
		for _, img := range imgs {
			statuses[img.Status]++
		}
		assert.Equal(t, map[string]int{store.ImageOK: 2, store.ImageQueued: 1}, statuses)

		// Fixture Fandom has one tag of each relation; its synonym points back at it.
		fandom := seeded.Tags["Fixture Fandom"]
		require.NotZero(t, fandom)
		for _, rel := range []store.TagRelation{store.TagParents, store.TagChildren, store.TagMetaTags,
			store.TagSubTags, store.TagSynonyms} {
			groups, err := tx.RelatedTags(ctx, fandom, rel, 10)
			require.NoError(t, err)
			require.Len(t, groups, 1, "relation %d", rel)
			assert.Equal(t, 1, groups[0].Total, "relation %d", rel)
		}
		syn, err := tx.TagInfoByID(ctx, seeded.Tags["Fixture Fandom Synonym"])
		require.NoError(t, err)
		assert.Equal(t, fandom, syn.MergerID)
		return nil
	}))
}

// TestSeedSources: one source in each state, and the active one has a job in each state.
func TestSeedSources(t *testing.T) {
	ctx := context.Background()
	dirs, _ := testDirs(t)
	seeded, err := Seed(ctx, dirs, slog.New(slog.DiscardHandler))
	require.NoError(t, err)
	st, err := store.Open(ctx, dirs.Data, store.Options{})
	require.NoError(t, err)
	t.Cleanup(func() { require.NoError(t, st.Close()) })
	require.NoError(t, st.InReadTx(ctx, func(ctx context.Context, tx *store.ReadTx) error {
		states := map[string]model.SourceState{}
		for key, id := range seeded.Sources {
			src, err := tx.GetSource(ctx, id)
			require.NoError(t, err, key)
			states[key] = src.State
		}
		assert.Equal(t, map[string]model.SourceState{
			SourceActive: model.SourceActive, SourcePending: model.SourcePendingConfirm, SourcePaused: model.SourcePaused,
			SourceStopped: model.SourceCancelled, SourceDone: model.SourceDoneBackfill,
		}, states)

		active, err := tx.FindJobs(ctx, model.JobFilter{SourceID: seeded.Sources[SourceActive], Limit: 20})
		require.NoError(t, err)
		jobStates := map[string]int{}
		for _, j := range active {
			jobStates[j.State]++
		}
		assert.Equal(t, map[string]int{model.JobDone: 1, model.JobQueued: 2, model.JobRunning: 1, model.JobFailed: 1}, jobStates)
		stopped, err := tx.FindJobs(ctx, model.JobFilter{SourceID: seeded.Sources[SourceStopped], Limit: 20})
		require.NoError(t, err)
		require.Len(t, stopped, 1)
		assert.Equal(t, model.JobCancelled, stopped[0].State)

		hb, err := tx.Heartbeat(ctx)
		require.NoError(t, err)
		assert.Equal(t, model.DaemonStopped, hb.Phase, "a stopped daemon reads the same however long the run takes")
		return nil
	}))
}

// TestSeedSourceAdds: each seeded source add reads back as the API reports it.
func TestSeedSourceAdds(t *testing.T) {
	ctx := context.Background()
	dirs, _ := testDirs(t)
	seeded, err := Seed(ctx, dirs, slog.New(slog.DiscardHandler))
	require.NoError(t, err)
	st, err := store.Open(ctx, dirs.Data, store.Options{})
	require.NoError(t, err)
	t.Cleanup(func() { require.NoError(t, st.Close()) })
	ctl := controllers.New(controllers.Options{Store: st, Logger: slog.New(slog.DiscardHandler)})

	outcome := func(key string) controllers.SourceAddOutcome {
		t.Helper()
		o, err := ctl.SourceAddOutcome(ctx, seeded.SourceAdds[key])
		require.NoError(t, err, key)
		return o
	}
	assert.Equal(t, model.JobQueued, outcome(SourceAddQueued).State)
	for key, source := range map[string]string{SourceAddDone: SourceActive, SourceAddConfirm: SourcePending} {
		o := outcome(key)
		assert.Equal(t, model.JobDone, o.State, key)
		require.NotNil(t, o.Result, key)
		assert.Equal(t, seeded.Sources[source], o.Result.Source.ID, key)
		assert.Equal(t, 20, o.Result.Blurbs, key)
	}
	exists := outcome(SourceAddExists)
	assert.Equal(t, model.JobFailed, exists.State)
	assert.Equal(t, seeded.Sources[SourceActive], exists.ExistingSourceID)
	failed := outcome(SourceAddFailed)
	assert.Equal(t, model.JobFailed, failed.State)
	assert.Equal(t, string(controllers.CodeNotFound), failed.Error)
}

// TestSeedRefusesUsedDir: Seed never writes into a directory that holds anything.
func TestSeedRefusesUsedDir(t *testing.T) {
	dirs, data := testDirs(t)
	require.NoError(t, os.WriteFile(filepath.Join(data, "existing"), nil, 0o600))
	_, err := Seed(context.Background(), dirs, slog.New(slog.DiscardHandler))
	require.ErrorContains(t, err, "not empty")
}
