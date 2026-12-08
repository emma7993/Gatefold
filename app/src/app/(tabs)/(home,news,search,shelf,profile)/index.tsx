import { Ionicons } from "@expo/vector-icons";
import { router, useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useTranslation } from "react-i18next";

import { useAuth } from "@/auth/AuthProvider";
import { Cover } from "@/components/Cover";
import { FollowingFeed } from "@/components/FollowingFeed";
import { Gatefold } from "@/components/Gatefold";
import { Screen } from "@/components/ui";
import { albumKey, openAlbum } from "@/lib/albums";
import { inboxUnread } from "@/lib/inbox";
import { unreadCount } from "@/lib/social";
import { supabase } from "@/lib/supabase";
import type { SearchResult } from "@/lib/types";
import { colors, radius, space, type } from "@/theme";

type Section = {
  key: "for_you" | "artists_new" | "related" | "genre" | "charts" | "recent";
  label?: string;
  albums: SearchResult[];
};
type Feed = { has_taste: boolean; sections: Section[] };

// Inicio: records picked from the person's questionnaire (home-feed).
export default function Home() {
  const { t } = useTranslation();
  const [feed, setFeed] = useState<Feed | null>(null);
  const [failed, setFailed] = useState(false);
  const [opening, setOpening] = useState<string | null>(null);
  const [noted, setNoted] = useState<Set<number>>(new Set());
  const { session } = useAuth();
  const [mode, setMode] = useState<"for_you" | "following">("for_you");
  const [unread, setUnread] = useState(0);
  const [inbox, setInbox] = useState(0);
  const [focusKey, setFocusKey] = useState(0);

  const load = useCallback(async () => {
    const { data, error } = await supabase.functions.invoke<Feed>("home-feed", {
      method: "POST",
      body: {},
    });
    if (error || !data || !Array.isArray(data.sections)) setFailed(true);
    else {
      setFailed(false);
      setFeed({
        has_taste: Boolean(data.has_taste),
        sections: data.sections.filter(
          (s) => Array.isArray(s?.albums) && s.albums.length,
        ),
      });
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      load();
      setFocusKey((k) => k + 1);
      if (session?.user.id) {
        unreadCount(session.user.id).then(setUnread);
        inboxUnread().then(setInbox);
      }
    }, [load, session?.user.id]),
  );

  // "Más como este" / "No me interesa": saved, and the Home adapts on next load.
  async function feedback(a: SearchResult, kind: "more" | "less") {
    const me = session?.user.id;
    if (!me || !a.deezer_id) return;
    if (kind === "less") {
      setFeed(
        (f) =>
          f && {
            ...f,
            sections: f.sections.map((s) => ({
              ...s,
              albums: s.albums.filter((x) => x.deezer_id !== a.deezer_id),
            })),
          },
      );
    } else {
      setNoted((n) => new Set(n).add(a.deezer_id!));
    }
    await supabase
      .from("rec_feedback")
      .upsert(
        {
          user_id: me,
          deezer_album_id: a.deezer_id,
          deezer_artist_id: a.artist_deezer_id ?? null,
          kind,
          created_at: new Date().toISOString(),
        },
        { onConflict: "user_id,deezer_album_id" },
      );
  }

  async function open(a: SearchResult) {
    setOpening(albumKey(a));
    await openAlbum(a);
    setOpening(null);
  }

  return (
    <Screen
      scroll
      style={{
        gap: space.xl,
        paddingBottom: space.xxl * 2,
        paddingHorizontal: 0,
      }}
    >
      <View style={styles.header}>
        <Gatefold size={22} />
        <Text style={[type.title, { fontSize: 26, flex: 1 }]}>Gatefold</Text>
        <Pressable
          testID="open-inbox"
          onPress={() => router.push("/inbox")}
          hitSlop={8}
          style={styles.bell}
          accessibilityRole="button"
          accessibilityLabel={t("inbox.title")}
        >
          <Ionicons
            name={inbox ? "chatbubbles" : "chatbubbles-outline"}
            size={24}
            color={colors.text}
          />
          {inbox ? (
            <View style={styles.badge}>
              <Text style={styles.badgeText}>{inbox > 9 ? "9+" : inbox}</Text>
            </View>
          ) : null}
        </Pressable>
        <Pressable
          testID="open-notifications"
          onPress={() => router.push("/notifications")}
          hitSlop={8}
          style={styles.bell}
          accessibilityRole="button"
          accessibilityLabel={t("notifications.title")}
        >
          <Ionicons
            name={unread ? "notifications" : "notifications-outline"}
            size={24}
            color={colors.text}
          />
          {unread ? (
            <View style={styles.badge}>
              <Text style={styles.badgeText}>{unread > 9 ? "9+" : unread}</Text>
            </View>
          ) : null}
        </Pressable>
      </View>

      <View style={styles.segment}>
        {(["for_you", "following"] as const).map((k) => (
          <Pressable
            key={k}
            testID={`mode-${k}`}
            onPress={() => setMode(k)}
            style={[styles.segBtn, mode === k && styles.segOn]}
            accessibilityRole="tab"
            accessibilityState={{ selected: mode === k }}
          >
            <Text
              style={[
                styles.segText,
                mode === k && { color: colors.accentText },
              ]}
            >
              {t(`feed.mode.${k}`)}
            </Text>
          </Pressable>
        ))}
      </View>

      {mode === "following" ? (
        <FollowingFeed key={focusKey} />
      ) : (
        <>
          {feed && !feed.has_taste ? (
            <Pressable
              testID="taste-cta"
              onPress={() => router.push("/taste-edit")}
              style={styles.cta}
              accessibilityRole="button"
            >
              <View style={{ flex: 1, gap: 4 }}>
                <Text style={[type.title, { fontSize: 19 }]}>
                  {t("taste.homeCta")}
                </Text>
                <Text style={type.small}>{t("taste.homeCtaHint")}</Text>
              </View>
              <Ionicons
                name="chevron-forward"
                size={22}
                color={colors.accent}
              />
            </Pressable>
          ) : null}

          {!feed && !failed ? (
            <ActivityIndicator
              color={colors.accent}
              style={{ marginTop: space.xxl }}
            />
          ) : null}
          {failed ? (
            <Text style={[type.small, { paddingHorizontal: space.lg }]}>
              {t("errors.network")}
            </Text>
          ) : null}

          {feed?.sections.map((s, i) => (
            <View key={`${s.key}-${i}`} style={{ gap: space.md }}>
              <Text style={styles.rowTitle}>
                {t(`home.${s.key}`, { label: s.label })}
              </Text>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={{
                  gap: space.md,
                  paddingHorizontal: space.lg,
                }}
              >
                {s.albums.map((a) => (
                  <Pressable
                    key={albumKey(a)}
                    onPress={() => open(a)}
                    style={styles.card}
                    accessibilityRole="button"
                    accessibilityLabel={`${a.title} — ${a.artist_credit}`}
                  >
                    <View>
                      <Cover
                        uri={a.cover_thumb_url ?? a.cover_url}
                        size={140}
                      />
                      {opening === albumKey(a) ? (
                        <View style={[StyleSheet.absoluteFill, styles.loading]}>
                          <ActivityIndicator color={colors.accent} />
                        </View>
                      ) : null}
                    </View>
                    <Text style={styles.cardTitle} numberOfLines={1}>
                      {a.title}
                    </Text>
                    <Text style={type.small} numberOfLines={1}>
                      {a.artist_credit}
                    </Text>
                    {s.key === "for_you" && a.because ? (
                      <Text style={styles.because} numberOfLines={1}>
                        {t("home.because", { name: a.because })}
                      </Text>
                    ) : null}
                    {s.key === "for_you" ? (
                      <View style={styles.fbRow}>
                        <Pressable
                          testID={`more-${a.deezer_id}`}
                          onPress={() => feedback(a, "more")}
                          hitSlop={6}
                          style={[
                            styles.fb,
                            noted.has(a.deezer_id ?? -1) && styles.fbOn,
                          ]}
                          accessibilityRole="button"
                          accessibilityLabel={`${t("home.more")}: ${a.title}`}
                        >
                          <Ionicons
                            name={
                              noted.has(a.deezer_id ?? -1)
                                ? "checkmark"
                                : "thumbs-up-outline"
                            }
                            size={15}
                            color={
                              noted.has(a.deezer_id ?? -1)
                                ? colors.accentText
                                : colors.text
                            }
                          />
                        </Pressable>
                        <Pressable
                          testID={`less-${a.deezer_id}`}
                          onPress={() => feedback(a, "less")}
                          hitSlop={6}
                          style={styles.fb}
                          accessibilityRole="button"
                          accessibilityLabel={`${t("home.less")}: ${a.title}`}
                        >
                          <Ionicons
                            name="close"
                            size={15}
                            color={colors.text}
                          />
                        </Pressable>
                      </View>
                    ) : null}
                  </Pressable>
                ))}
              </ScrollView>
            </View>
          ))}
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  bell: {
    width: 40,
    height: 40,
    alignItems: "center",
    justifyContent: "center",
  },
  badge: {
    position: "absolute",
    top: 2,
    right: 0,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: colors.accent,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 4,
  },
  badgeText: { color: colors.accentText, fontSize: 11, fontWeight: "800" },
  segment: {
    flexDirection: "row",
    gap: space.sm,
    paddingHorizontal: space.lg,
    marginTop: -space.sm,
  },
  segBtn: {
    minHeight: 36,
    paddingHorizontal: space.lg,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    justifyContent: "center",
  },
  segOn: { backgroundColor: colors.text, borderColor: colors.text },
  segText: { color: colors.text, fontWeight: "700", fontSize: 14 },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
    paddingHorizontal: space.lg,
  },
  cta: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    marginHorizontal: space.lg,
    padding: space.lg,
    borderRadius: radius.lg,
    backgroundColor: colors.inner,
    borderWidth: 1,
    borderColor: colors.accent,
  },
  rowTitle: {
    color: colors.text,
    fontSize: 20,
    fontWeight: "800",
    letterSpacing: -0.3,
    paddingHorizontal: space.lg,
  },
  card: { width: 140, gap: 4 },
  cardTitle: {
    color: colors.text,
    fontSize: 14,
    fontWeight: "600",
    marginTop: 4,
  },
  loading: {
    backgroundColor: "rgba(0,0,0,0.55)",
    alignItems: "center",
    justifyContent: "center",
  },
  because: { color: colors.accent, fontSize: 11, fontWeight: "600" },
  fbRow: { flexDirection: "row", gap: space.sm, marginTop: 4 },
  fb: {
    width: 34,
    height: 30,
    borderRadius: radius.pill,
    backgroundColor: colors.surfaceAlt,
    alignItems: "center",
    justifyContent: "center",
  },
  fbOn: { backgroundColor: colors.accent },
});
