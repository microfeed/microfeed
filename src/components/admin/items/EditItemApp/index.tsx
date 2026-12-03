import SeoEditor from "@/components/admin/shared/SeoEditor";
import PodcastEditor from "@/components/admin/shared/PodcastEditor";
import {scrollExpandedAdminSectionIntoView} from "@/client/AdminSectionScroll";
import {automaticItemSlug, itemUrl} from "@/shared/ItemUrls";
import {mergeOverrides} from "@/shared/Seo";
import React from 'react';
import axios from "axios";
import {Trash2Icon} from "lucide-react";
import {navigate} from 'astro:transitions/client';
import AdminPageApp from '@/components/admin/shared/AdminPageApp';
import AdminInput from "@/components/admin/shared/AdminInput";
import Requests from "@/client/requests";
import {
  randomShortUUID,
  ADMIN_URLS,
  PUBLIC_URLS,
  resolvePublicBucketUrl,
} from '@/shared/StringUtils';
import AdminImageUploaderApp from "@/components/admin/shared/AdminImageUploaderApp";
import AdminDatetimePicker from '@/components/admin/shared/AdminDatetimePicker';
import {datetimeLocalStringToMs, datetimeLocalToMs} from "@/shared/TimeUtils";
import AdminRadioGroup from "@/components/admin/shared/AdminRadioGroup";
import {showToast} from "@/client/ToastUtils";
import MediaManager from "./components/MediaManager";
import ImageDescriptionEditor from "@/components/admin/shared/ImageDescriptionEditor";
import ChecklistPanel from "./components/ChecklistPanel";
import ProofreadingPanel, {
  type ProofreadingSuggestion,
} from "./components/ProofreadingPanel";
import SecondReaderPanel from "./components/SecondReaderPanel";
import SecondReaderController, {
  EMPTY_SECOND_READER_STATE,
  type SecondReaderState,
} from "@/client/SecondReaderController";
import PublishOverrideDialog from "./components/ChecklistPanel/PublishOverrideDialog";
import {
  ONBOARDING_TYPES,
  STATUSES,
  ITEM_STATUSES_DICT,
  ENCLOSURE_CATEGORIES,
} from "@/shared/Constants";
import type {AiTaskState} from "@/shared/AiSettings";
import {AdminSideQuickLinks, SideQuickLink} from "@/components/admin/shared/AdminSideQuickLinks";
import AdminRichEditor from "@/components/admin/shared/AdminRichEditor";
import AdminHelpLabel from "@/components/admin/shared/AdminHelpLabel";
import {
  ITEM_CONTROLS,
  CONTROLS_TEXTS_DICT
} from "./AdminHelpContent";
import {
  preventCloseWhenChanged,
} from "@/client/BrowserUtils";
import AutosaveCoordinator, {
  type AutosaveState,
} from "@/client/AutosaveCoordinator";
import {getMediaFileFromUrl} from "@/shared/MediaFileUtils";
import type {FeedContent, OnboardingResult} from "@/types";
import {Button} from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import {queueReplacedImageUrl} from "@/client/ImageUploadUtils";
import AdminSaveAction from "@/components/admin/shared/AdminSaveAction";
import {cn} from "@/lib/utils";
import {MAX_CATEGORIES_PER_ITEM, type CategoryRecord} from "@/shared/Categories";
import {
  SERIES_KINDS,
  type SeriesKind,
  type SeriesRecord,
} from "@/shared/Series";
import {
  blockingFindings,
  checkItemForPublication,
  type ChecklistContext,
  type ChecklistFinding,
  type ChecklistOverrideRecord,
  type ChecklistStyleException,
} from "@/shared/PrePublishChecklist";
import {applyChecklistFindingFixes} from "@/shared/ChecklistFixes";
import {nativeWebMcpAvailable} from "@/client/webmcp/feature-detection";
import {WEBMCP_INTERACTION_HEADERS} from "@/shared/WebMcp";
import type {SaveItemDraftInput} from "@/client/webmcp/schemas";
import SpellcheckController, {
  type SpellcheckState,
} from "@/client/spellcheck/controller";
import {
  spellingWordsForHighlight,
  unresolvedSpellingWords,
} from "@/client/spellcheck/Spellchecker";
import {currentParagraphHtml} from "@/client/spellcheck/paragraph";
import {
  normalizePersonalWords,
  type AiSpellingVariant,
} from "@/shared/AiSettings";
import {
  applyProofreadingProposal,
  proofreadingProposalStatuses,
  proposalFingerprint,
  type ProofreadingProposal,
} from "@/shared/Proofreading";

const SUBMIT_STATUS__START = 1;

function itemCategoryIds(item: Record<string, unknown>): string[] {
  const value = item.categories;
  if (!Array.isArray(value)) return [];
  return value.map((entry) =>
    typeof entry === "string"
      ? entry
      : (entry as {id?: unknown})?.id
  ).filter((id): id is string => typeof id === "string" && id.length > 0);
}

function itemKind(item: Record<string, unknown>): SeriesKind {
  const category = (item.mediaFile as {category?: unknown})?.category;
  return category === ENCLOSURE_CATEGORIES.AUDIO
    ? SERIES_KINDS.PODCAST
    : SERIES_KINDS.POST;
}

function itemSeriesId(item: Record<string, unknown>): string | null {
  const series = item.series;
  if (typeof series === "string") return series;
  const id = (series as {id?: unknown})?.id;
  return typeof id === "string" && id.length > 0 ? id : null;
}

function itemSeriesNumber(item: Record<string, unknown>): string {
  const series = item.series;
  const number = (series as {series_number?: unknown})?.series_number;
  return number === null || number === undefined || number === ""
    ? ""
    : String(number);
}

function uniqueProposals(
  proposals: readonly ProofreadingProposal[],
): ProofreadingProposal[] {
  const seen = new Set<string>();
  const unique: ProofreadingProposal[] = [];
  for (const proposal of proposals) {
    const fingerprint = proposalFingerprint(proposal);
    if (seen.has(fingerprint)) continue;
    seen.add(fingerprint);
    unique.push(proposal);
  }
  return unique;
}

function initItem(itemId: string) {
  return ({
    status: STATUSES.UNPUBLISHED,
    pubDateMs: datetimeLocalToMs(new Date()),
    pubDateIsDraftDefault: true,
    guid: itemId,
    'itunes:explicit': false,
    'itunes:block': false,
    'itunes:episodeType': 'full',
  });
}

interface Props {
  altTextAvailability?: AiTaskState;
  categories: CategoryRecord[];
  checklistContext: ChecklistContext;
  feedContent: FeedContent;
  itemId?: string;
  onboardingResult: OnboardingResult;
  proofreadingRejections?: string[];
  proofreadingSettings?: {
    personalWords: string[];
    spellingVariant: AiSpellingVariant;
  };
  publishOverrides?: ChecklistOverrideRecord[];
  series: SeriesRecord[];
}

interface ItemSnapshot {
  deleteImageUrls: string[];
  item: Record<string, unknown>;
  webMcpSignal?: AbortSignal;
}

export default class EditItemApp extends React.Component<Props, any> {
  private autosave: AutosaveCoordinator<ItemSnapshot>;
  private cleanupNavigationGuard?: () => void;
  private mounted = false;
  private publishRequested = false;
  private secondReader: SecondReaderController;
  private spellcheckController: SpellcheckController;
  private webMcpController?: AbortController;
  private webMcpLoadVersion = 0;
  private webMcpSaveSignal?: AbortSignal;

  constructor(props: Props) {
    super(props);

    this.onSubmit = this.onSubmit.bind(this);
    this.onDelete = this.onDelete.bind(this);
    this.publish = this.publish.bind(this);
    this.confirmOverride = this.confirmOverride.bind(this);
    this.onUpdateItemMeta = this.onUpdateItemMeta.bind(this);
    this.onUpdateItemStatus = this.onUpdateItemStatus.bind(this);
    this.saveSnapshot = this.saveSnapshot.bind(this);
    this.acceptProofreading = this.acceptProofreading.bind(this);
    this.rejectProofreading = this.rejectProofreading.bind(this);
    this.addPersonalWord = this.addPersonalWord.bind(this);
    this.checkProofreading = this.checkProofreading.bind(this);
    this.allowStyleException = this.allowStyleException.bind(this);
    this.fixStyleFindings = this.fixStyleFindings.bind(this);

    const action = props.itemId ? 'edit' : 'create';
    const itemId = props.itemId || randomShortUUID();
    const proofreadingSettings = props.proofreadingSettings ?? {
      personalWords: [],
      spellingVariant: "us" as const,
    };
    const feed = {
      ...props.feedContent,
      items: props.feedContent.items ? [...props.feedContent.items] : [],
    };
    const item = feed.item
      ? {...feed.item, guid: feed.item.guid || itemId}
      : initItem(itemId);

    this.state = {
      feed,
      item,
      submitStatus: null,
      itemId,
      action,

      autosaveState: {dirty: false, phase: "idle"} satisfies AutosaveState,
      grammarProposals: [] as ProofreadingProposal[],
      overrideError: undefined,
      overrideFindings: [] as ChecklistFinding[],
      overrideOpen: false,
      personalWords: [...proofreadingSettings.personalWords],
      proofreadingChecking: false,
      proofreadingError: undefined as string | undefined,
      proofreadingNote: undefined as string | undefined,
      publishOverrides: [...(props.publishOverrides ?? [])],
      recordingOverride: false,
      rejectedFingerprints: [...(props.proofreadingRejections ?? [])],
      replacedImageUrls: [],
      secondReader: {...EMPTY_SECOND_READER_STATE} as SecondReaderState,
      spellcheck: {
        dictionaryWords: {},
        misspelledWords: [],
        proposals: [],
      } satisfies SpellcheckState,
      spellingReady: false,
      styleExceptions: [
        ...(props.checklistContext?.styleExceptions ?? []),
      ] as ChecklistStyleException[],
    };

    this.spellcheckController = new SpellcheckController({
      personalWords: this.state.personalWords,
      spellingVariant: proofreadingSettings.spellingVariant,
    }, (spellcheck) => {
      if (!this.mounted) return;
      this.setState({spellcheck, spellingReady: true});
    });

    this.secondReader = new SecondReaderController({
      getItemId: () => this.state.itemId,
      onChange: (secondReader) => {
        if (this.mounted) this.setState({secondReader});
      },
      showError: (message) => showToast(message, "error"),
    });

    this.autosave = new AutosaveCoordinator({
      getSnapshot: () => ({
        deleteImageUrls: [...this.state.replacedImageUrls],
        item: {id: this.state.itemId, ...this.state.item},
        ...(this.webMcpSaveSignal
          ? {webMcpSignal: this.webMcpSaveSignal}
          : {}),
      }),
      onError: (error) => this.showSaveError(error),
      onStateChange: (autosaveState) => {
        if (this.mounted) this.setState({autosaveState});
      },
      save: this.saveSnapshot,
    });
  }

  componentDidMount() {
    this.mounted = true;
    this.cleanupNavigationGuard = preventCloseWhenChanged(
      () => this.autosave.hasUnsavedChanges(),
    );

    const {action, item} = this.state;
    if (action === 'create') {
      const {mediaFile} = item;
      const urlParams = new URLSearchParams(window.location.search);
      const title = urlParams.get('title') || '';

      const mediaFileFromUrl = getMediaFileFromUrl(urlParams);

      if (mediaFileFromUrl && Object.keys(mediaFileFromUrl).length > 0) {
        const attrDict = {
          title,
          mediaFile: {
            ...mediaFile,
            ...mediaFileFromUrl,
          },
        };
        this.onUpdateItemMeta(attrDict);
      }
    }
    this.reconcileWebMcpTool();
    this.spellcheckController.setHtml(String(this.state.item.description ?? ""));
  }

  componentDidUpdate(_previousProps: Props, previousState: any) {
    if (previousState.item.status !== this.state.item.status) {
      this.reconcileWebMcpTool();
    }
    if (previousState.item.description !== this.state.item.description) {
      this.spellcheckController.setHtml(
        String(this.state.item.description ?? ""),
      );
    }
  }

  componentWillUnmount() {
    this.mounted = false;
    this.webMcpLoadVersion += 1;
    this.webMcpController?.abort();
    this.autosave.dispose();
    this.secondReader.dispose();
    this.spellcheckController.dispose();
    this.cleanupNavigationGuard?.();
  }

  onUpdateItemMeta(attrDict: any, extraDict?: any, immediate = false) {
    this.setState((prevState: any) => ({
      item: {...prevState.item, ...attrDict,},
      ...extraDict,
    }), () => this.autosave.markChanged({immediate}));
  }

  /**
   * Every path to Published passes the same gate: the save card's Publish
   * button and the status radio. Autosaving an unpublished draft never runs
   * the gate, because publishing and autosaving share one write path.
   */
  onUpdateItemStatus(nextStatus: number) {
    if (nextStatus === STATUSES.PUBLISHED) {
      this.publish();
      return;
    }
    this.applyItemStatus(nextStatus);
  }

  applyItemStatus(nextStatus: number) {
    const publicationFields = nextStatus === STATUSES.PUBLISHED &&
        this.state.item.pubDateIsDraftDefault === true
      ? {
          pubDateIsDraftDefault: false,
          pubDateMs: Date.now(),
        }
      : {};
    this.onUpdateItemMeta({
      ...publicationFields,
      status: nextStatus,
    }, undefined, true);
  }

  checklistFindings(): ChecklistFinding[] {
    const item = this.state.item;
    const seriesId = itemSeriesId(item);
    const seriesNumber = itemSeriesNumber(item);
    return checkItemForPublication({
      categories: itemCategoryIds(item),
      content_html: String(item.description ?? ""),
      ...(typeof item.pubDateMs === "number" && Number.isFinite(item.pubDateMs)
        ? {pub_date_ms: item.pubDateMs}
        : {}),
      ...(typeof item.seo?.description === "string"
        ? {seo_description: item.seo.description}
        : {}),
      ...(seriesId ? {series_id: seriesId} : {}),
      ...(seriesNumber !== "" ? {series_number: Number(seriesNumber)} : {}),
      ...(typeof item.applySlug === "string" ? {slug: item.applySlug} : {}),
      title: String(item.title ?? ""),
    }, {
      ...this.props.checklistContext,
      now: Date.now(),
      styleExceptions: this.state.styleExceptions,
    });
  }

  openOverride(findings: ChecklistFinding[]) {
    this.setState({
      overrideError: undefined,
      overrideFindings: findings,
      overrideOpen: true,
    });
  }

  publish() {
    const findings = this.checklistFindings();
    if (blockingFindings(findings).length > 0) {
      this.openOverride(findings);
      return;
    }
    this.commitPublish();
  }

  private commitPublish() {
    this.publishRequested = true;
    this.applyItemStatus(STATUSES.PUBLISHED);
  }

  async confirmOverride() {
    const {itemId, overrideFindings} = this.state;
    this.setState({overrideError: undefined, recordingOverride: true});
    let createdAtMs = Date.now();
    try {
      const response = await Requests.axiosPost(
        ADMIN_URLS.ajaxItemPublishOverride(),
        {findings: overrideFindings, itemId},
        {timeout: 15_000},
      );
      if (typeof response?.data?.createdAtMs === "number") {
        createdAtMs = response.data.createdAtMs;
      }
    } catch {
      if (!this.mounted) return;
      this.setState({
        overrideError:
          "Couldn’t record the override. Your changes are still on this page.",
        recordingOverride: false,
      });
      return;
    }
    if (!this.mounted) return;
    this.setState({
      overrideFindings: [],
      overrideOpen: false,
      publishOverrides: [
        ...this.state.publishOverrides,
        {createdAtMs, findings: overrideFindings, itemId},
      ],
      recordingOverride: false,
    });
    this.commitPublish();
  }

  /**
   * Local spelling and model grammar share one list. A rejected suggestion is
   * filtered here so it stays gone across passes, and applicability is checked
   * once against the current HTML.
   */
  proofreadingSuggestions(): ProofreadingSuggestion[] {
    const html = String(this.state.item.description ?? "");
    const rejected = new Set<string>(this.state.rejectedFingerprints);
    const local = this.state.spellcheck.proposals as ProofreadingProposal[];
    const dictionaryWords = this.state.spellcheck.dictionaryWords as
      Record<string, string>;
    const proposals = uniqueProposals([
      ...local,
      ...this.state.grammarProposals,
    ]).filter((proposal) => !rejected.has(proposalFingerprint(proposal)));
    const statuses = proofreadingProposalStatuses(html, proposals);
    return proposals
      .filter((proposal) =>
        statuses.get(proposalFingerprint(proposal)) !== "missing")
      .map((proposal) => {
        const fingerprint = proposalFingerprint(proposal);
        const dictionaryWord = dictionaryWords[fingerprint];
        const status = statuses.get(fingerprint);
        return {
          canApply: status === "applicable",
          ...(dictionaryWord ? {dictionaryWord} : {}),
          ...(status === "excluded"
            ? {
                manualReason:
                  "This change is inside protected text (code, a link, a quotation, or a URL).",
              }
            : status === "ambiguous"
              ? {
                  manualReason:
                    "This change can’t be applied verbatim (for example, it spans formatting or occurs more than once).",
                }
              : {}),
          proposal,
        };
      });
  }

  /**
   * Underlined words the checker could not turn into a concrete suggestion.
   * Words that did produce a proposal are excluded even when the author
   * rejected it, so a rejection does not resurface as an unresolved word.
   */
  proofreadingUnresolvedWords(): string[] {
    return unresolvedSpellingWords(this.state.spellcheck);
  }

  /** Underlines for words that still have an open suggestion. */
  proofreadingUnderlinedWords(): string[] {
    return spellingWordsForHighlight(
      this.state.spellcheck,
      new Set(this.state.rejectedFingerprints),
    );
  }

  private removeProofreadingProposal(proposal: ProofreadingProposal) {
    const fingerprint = proposalFingerprint(proposal);
    this.setState((previous: any) => ({
      grammarProposals: previous.grammarProposals.filter(
        (entry: ProofreadingProposal) =>
          proposalFingerprint(entry) !== fingerprint,
      ),
      spellcheck: {
        ...previous.spellcheck,
        proposals: previous.spellcheck.proposals.filter(
          (entry: ProofreadingProposal) =>
            proposalFingerprint(entry) !== fingerprint,
        ),
      },
    }));
  }

  acceptProofreading(suggestion: ProofreadingSuggestion) {
    const html = String(this.state.item.description ?? "");
    const result = applyProofreadingProposal(html, suggestion.proposal);
    if (!result.applied) {
      showToast(
        suggestion.manualReason ??
          "That suggestion can’t be applied automatically. Fix it in the editor instead.",
        "error",
      );
      return;
    }
    this.removeProofreadingProposal(suggestion.proposal);
    this.onUpdateItemMeta({description: result.html});
  }

  rejectProofreading(suggestion: ProofreadingSuggestion) {
    const {itemId} = this.state;
    const fingerprint = proposalFingerprint(suggestion.proposal);
    this.setState((previous: any) => ({
      rejectedFingerprints: [
        ...new Set([...previous.rejectedFingerprints, fingerprint]),
      ],
    }));
    this.removeProofreadingProposal(suggestion.proposal);
    Requests.axiosPost(ADMIN_URLS.ajaxAiProofreadingRejection(), {
      itemId,
      proposal: suggestion.proposal,
    }).catch(() => {
      showToast(
        "Couldn’t save the rejection. It stays hidden on this page.",
        "error",
      );
    });
  }

  async addPersonalWord(word: string) {
    let personalWords: string[];
    try {
      personalWords = normalizePersonalWords([
        ...this.state.personalWords,
        word,
      ]);
    } catch (error) {
      showToast(
        error instanceof Error ? error.message : "That is not a single word.",
        "error",
      );
      return;
    }
    this.setState({personalWords});
    this.spellcheckController.setSettings({
      personalWords,
      spellingVariant:
        this.props.proofreadingSettings?.spellingVariant ?? "us",
    });
    try {
      await axios.patch(ADMIN_URLS.ajaxAiSettings(), {personalWords});
      showToast(`“${word}” added to your dictionary.`, "success");
    } catch {
      showToast(
        "Couldn’t save the dictionary entry. It applies on this page.",
        "error",
      );
    }
  }

  async checkProofreading(scope: "document" | "paragraph") {
    const html = scope === "paragraph"
      ? currentParagraphHtml()
      : String(this.state.item.description ?? "");
    if (!html || !html.trim()) {
      const hasVisualEditor = Boolean(
        document.querySelector(".admin-rich-editor .ql-editor"),
      );
      this.setState({
        proofreadingError: scope === "paragraph"
          ? hasVisualEditor
            ? "Place the cursor in a paragraph first."
            : "Switch to the visual editor to check a paragraph, or use Check document in HTML source mode."
          : "Add some text first.",
      });
      return;
    }
    this.setState({
      proofreadingChecking: true,
      proofreadingError: undefined,
      proofreadingNote: undefined,
    });
    try {
      const response = await Requests.axiosPost(
        ADMIN_URLS.ajaxAiProofread(),
        {html, itemId: this.state.itemId},
        {timeout: 30_000},
      );
      if (!this.mounted) return;
      const incoming = Array.isArray(response?.data?.proposals)
        ? response.data.proposals as ProofreadingProposal[]
        : [];
      this.setState((previous: any) => ({
        // A whole-document pass is authoritative; a paragraph pass adds to
        // what the author has not reviewed yet.
        grammarProposals: uniqueProposals(
          scope === "document"
            ? incoming
            : [...previous.grammarProposals, ...incoming],
        ),
        ...(response?.data?.truncated
          ? {
              proofreadingNote:
                "Checked the first 12,000 characters. Use Check paragraph for the rest.",
            }
          : {}),
      }));
    } catch (error: any) {
      if (!this.mounted) return;
      this.setState({
        proofreadingError:
          error?.response?.data?.error ??
          "Couldn’t check grammar. Try again.",
      });
    } finally {
      if (this.mounted) this.setState({proofreadingChecking: false});
    }
  }

  /**
   * An allowed exception is scoped to this item and this exact occurrence.
   * It is added optimistically so the finding disappears at once; a failed
   * save puts it back rather than hiding a finding that will return on reload.
   */
  allowStyleException(finding: ChecklistFinding) {
    const key = finding.exceptionKey;
    if (!key) return;
    const exception: ChecklistStyleException = {
      context: key.context,
      field: finding.field,
      original: key.original,
      rule: finding.rule,
    };
    const previous = this.state.styleExceptions;
    this.setState({styleExceptions: [...previous, exception]});
    Requests.axiosPost(ADMIN_URLS.ajaxHouseStyleException(), {
      itemId: this.state.itemId,
      ...exception,
    }).catch(() => {
      if (!this.mounted) return;
      this.setState({styleExceptions: previous});
      showToast(
        "Couldn’t save the exception. The finding is still shown.",
        "error",
      );
    });
  }

  /**
   * One action fixes every mechanical occurrence in the convention's group.
   * A fix that cannot be applied verbatim is reported instead of guessed at;
   * heading case and serial comma never reach here because they carry no fix.
   */
  fixStyleFindings(findings: ChecklistFinding[]) {
    if (!findings.some((finding) => finding.fix)) return;
    const result = applyChecklistFindingFixes(
      {
        body: String(this.state.item.description ?? ""),
        title: String(this.state.item.title ?? ""),
      },
      findings,
    );
    if (result.replaced === 0) {
      showToast(
        "That convention can’t be fixed automatically here. Fix it in the editor.",
        "error",
      );
      return;
    }
    const patch: Record<string, unknown> = {};
    if (result.body !== undefined) patch.description = result.body;
    if (result.title !== undefined) patch.title = result.title;
    this.onUpdateItemMeta(patch);
    showToast(
      `Fixed ${result.replaced} ${result.replaced === 1 ? "occurrence" : "occurrences"}.`,
      "success",
    );
  }

  async onDelete() {
    if (!await this.autosave.flush()) return;

    const {item, itemId} = this.state;
    this.setState({submitStatus: SUBMIT_STATUS__START});
    Requests.axiosPost(ADMIN_URLS.ajaxFeed(), {
      item: {id: itemId, ...item, status: STATUSES.DELETED},
    })
      .then(() => {
        showToast('Deleted!', 'success');
        this.setState({submitStatus: null}, () => {
          setTimeout(() => {
            void navigate(ADMIN_URLS.allItems());
          }, 1000);
        });
      })
      .catch((error: any) => {
        this.setState({submitStatus: null}, () => {
          if (!error.response) {
            showToast('Network error. Please refresh the page and try again.', 'error');
          } else {
            showToast('Failed. Please try again.', 'error');
          }
        });
      });
  }

  onSubmit(e: any) {
    e.preventDefault();
    void this.autosave.flush();
  }

  async saveSnapshot(snapshot: ItemSnapshot) {
    const {webMcpSignal, ...body} = snapshot;
    let response;
    if (webMcpSignal) {
      try {
        response = await Requests.axiosPost(ADMIN_URLS.ajaxFeed(), body, {
          headers: WEBMCP_INTERACTION_HEADERS,
          signal: webMcpSignal,
        });
      } finally {
        if (this.webMcpSaveSignal === webMcpSignal) {
          this.webMcpSaveSignal = undefined;
        }
      }
    } else {
      response = await Requests.axiosPost(ADMIN_URLS.ajaxFeed(), body);
    }
    if (!this.mounted) return;

    const created = this.state.action === 'create';
    const publishRequested = this.publishRequested;
    this.publishRequested = false;
    await new Promise<void>((resolve) => {
      this.setState((previousState: any) => ({
        action: created ? 'edit' : previousState.action,
        seoError: undefined,
        podcastError: undefined,
        item: {...previousState.item, ...response?.data?.itemUrl,
          ...(previousState.item.applySlug === snapshot.item.applySlug ? {applySlug: undefined} : {}),
        },
        feed: {
          ...previousState.feed,
          item: snapshot.item,
        },
        replacedImageUrls: previousState.replacedImageUrls.filter(
          (url: string) => !snapshot.deleteImageUrls.includes(url),
        ),
      }), () => {
        if (created) {
          window.history.replaceState(
            window.history.state,
            '',
            ADMIN_URLS.editItem(this.state.itemId),
          );
        }
        resolve();
      });
    });
    showToast(
      publishRequested && snapshot.item.status === STATUSES.PUBLISHED
        ? 'Item published'
        : created ? 'Item added.' : 'Item saved.',
      'success',
    );
  }

  showSaveError(error: any) {
    if (error?.response?.data?.error) this.setState({
      [String(error.response.data.error).startsWith("podcast.") ? "podcastError" : "seoError"]: error.response.data.error,
    });
    if (!error?.response) {
      showToast('Network error. Your changes are still on this page.', 'error');
    } else {
      showToast('Couldn’t save. Your changes are still on this page.', 'error');
    }
  }

  private reconcileWebMcpTool() {
    this.webMcpLoadVersion += 1;
    const loadVersion = this.webMcpLoadVersion;
    this.webMcpController?.abort();
    this.webMcpController = undefined;
    if (
      !this.mounted || this.state.item.status !== STATUSES.UNPUBLISHED ||
      !nativeWebMcpAvailable()
    ) {
      return;
    }
    void import("@/client/webmcp/editor-tools").then(
      ({registerItemDraftTool}) => {
        if (!this.mounted || loadVersion !== this.webMcpLoadVersion) return;
        const controller = new AbortController();
        this.webMcpController = controller;
        return registerItemDraftTool(
          controller.signal,
          (input, signal) => this.saveWebMcpDraft(input, signal),
        );
      },
    ).catch((error) => {
      if (!this.webMcpController?.signal.aborted) {
        this.webMcpController?.abort();
        console.warn(error);
      }
    });
  }

  private async saveWebMcpDraft(
    input: SaveItemDraftInput,
    signal: AbortSignal,
  ) {
    if (signal.aborted) throw signal.reason;
    if (this.state.item.status !== STATUSES.UNPUBLISHED) {
      throw new Error("WebMCP can save only the visible unpublished Item.");
    }
    this.webMcpSaveSignal = signal;
    await new Promise<void>((resolve) => {
      this.setState((previousState: any) => ({
        item: {
          ...previousState.item,
          ...(input._microfeed && Object.hasOwn(input._microfeed, "seo")
            ? {seo: mergeOverrides(previousState.item.seo, input._microfeed.seo ?? null)} : {}),
          ...(input._microfeed && Object.hasOwn(input._microfeed, "authors")
            ? {authorIdentities: input._microfeed.authors} : {}),
          ...(input._microfeed && Object.hasOwn(input._microfeed, "podcast")
            ? {podcast: mergeOverrides(previousState.item.podcast, input._microfeed.podcast ?? null)} : {}),
          ...(input._microfeed?.slug !== undefined ? {applySlug: input._microfeed.slug} : {}),
          ...(input.url !== undefined ? {link: input.url || undefined} : {}),
          ...(input.language !== undefined ? {language: input.language} : {}),
          ...(input.title !== undefined ? {title: input.title} : {}),
          ...(input.content_html !== undefined
            ? {description: input.content_html}
            : {}),
          status: STATUSES.UNPUBLISHED,
        },
      }), () => {
        this.autosave.markChanged({immediate: true});
        resolve();
      });
    });
    if (!await this.autosave.flush()) {
      throw new Error("The Item draft could not be saved.");
    }
    return {
      content_html: String(this.state.item.description ?? ""),
      editor_url: new URL(
        ADMIN_URLS.editItem(this.state.itemId),
        window.location.origin,
      ).toString(),
      id: this.state.itemId,
      status: "unpublished",
      title: String(this.state.item.title ?? ""),
    };
  }

  render() {
    const {autosaveState, submitStatus, itemId, item, action, feed} = this.state;
    const {onboardingResult} = this.props;
    const checklist = this.checklistFindings();
    const blockingChecklistCount = blockingFindings(checklist).length;
    const deleting = submitStatus === SUBMIT_STATUS__START;
    const {mediaFile} = item;
    const status = item.status || STATUSES.UNPUBLISHED;
    const mediaStorage = onboardingResult.result[
      ONBOARDING_TYPES.MEDIA_STORAGE
    ];
    const mediaStorageReady = mediaStorage?.ready !== false;

    const webGlobalSettings = feed.settings.webGlobalSettings || {};
    const publicBucketUrl = resolvePublicBucketUrl(
      webGlobalSettings.publicBucketUrl,
      window.location.hostname,
    );

    return (<AdminPageApp>
      <form className="grid grid-cols-1 gap-4 xl:grid-cols-12" onSubmit={this.onSubmit}>
        <div className="grid grid-cols-1 gap-4 xl:col-span-9">
          <div className="rounded-[14px] border bg-card p-5 text-card-foreground shadow-xs">
            <MediaManager
              labelComponent={<AdminHelpLabel help={CONTROLS_TEXTS_DICT[ITEM_CONTROLS.MEDIA_FILE]}/>}
              feed={feed}
              mediaStorage={mediaStorage}
              mediaStorageReady={mediaStorageReady}
              initMediaFile={mediaFile || {}}
              onMediaFileUpdated={(newMediaFile: any, options?: {immediate?: boolean}) => {
                this.onUpdateItemMeta({
                  mediaFile: {
                    ...mediaFile,
                    ...newMediaFile,
                  },
                }, undefined, options?.immediate);
              }}
            />
          </div>
          <div className="rounded-[14px] border bg-card p-5 text-card-foreground shadow-xs">
            <div className="flex">
              <div>
                <AdminHelpLabel help={CONTROLS_TEXTS_DICT[ITEM_CONTROLS.IMAGE]}/>
                <AdminImageUploaderApp
                  mediaType="item"
                  feed={feed}
                  mediaStorage={mediaStorage}
                  mediaStorageReady={mediaStorageReady}
                  publicBucketUrl={publicBucketUrl}
                  currentImageUrl={item.image}
                  imageMetadataTarget={action === 'edit'
                    ? {id: itemId, type: 'item'}
                    : undefined}
                  onImageDeleted={() => {
                    if (action === 'edit') {
                      this.setState((prevState: any) => ({
                        item: {
                          ...prevState.item,
                          image: undefined,
                        },
                      }));
                    } else {
                      this.onUpdateItemMeta({image: undefined}, undefined, true);
                    }
                  }}
                  onImageUploaded={(
                    cdnUrl: any,
                    _contentType: any,
                    replacedImageUrl: unknown,
                  ) => this.setState((prevState: any) => ({
                    item: {...prevState.item, image: cdnUrl},
                    replacedImageUrls: queueReplacedImageUrl(
                      prevState.replacedImageUrls,
                      replacedImageUrl,
                    ),
                  }), () => this.autosave.markChanged({immediate: true}))}
                />
              </div>
              <div className="ml-8 flex-1">
                <AdminInput
                  extraParams={{"data-checklist-field": "title"}}
                  labelComponent={<AdminHelpLabel help={CONTROLS_TEXTS_DICT[ITEM_CONTROLS.TITLE]}/>}
                  value={item.title}
                  onChange={(e: any) => {
                    const nextTitle = e.target.value;
                    const attrDict = {'title': nextTitle};
                    this.onUpdateItemMeta(attrDict);
                  }}
                />
                <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
                  <div data-checklist-field="date_published">
                    <AdminDatetimePicker
                      labelComponent={<AdminHelpLabel help={CONTROLS_TEXTS_DICT[ITEM_CONTROLS.PUB_DATE]}/>}
                      value={item.pubDateMs}
                      onChange={(e: any) => {
                        this.onUpdateItemMeta({
                          'pubDateIsDraftDefault': false,
                          'pubDateMs': datetimeLocalStringToMs(e.target.value),
                        });
                      }}
                    />
                  </div>
                  <AdminInput
                    labelComponent={<AdminHelpLabel help={CONTROLS_TEXTS_DICT[ITEM_CONTROLS.LINK]}/>}
                    value={item.link || ""}
                    placeholder={itemUrl({...item, id: itemId,
                      ...(action === "create" ? {publicPath: `/i/${automaticItemSlug(item.title || "")}/`} : {}),
                    }, window.location.origin)}
                    onChange={(e: any) => this.onUpdateItemMeta({'link': e.target.value}, {userChangedLink: true})}
                  />
                </div>
                <div className="grid grid-cols-1 gap-2 mt-4">
                  <AdminRadioGroup
                    labelComponent={<AdminHelpLabel help={CONTROLS_TEXTS_DICT[ITEM_CONTROLS.STATUS]}/>}
                    name="item-status"
                    value={String(status)}
                    options={[
                      {
                        label: (ITEM_STATUSES_DICT[STATUSES.PUBLISHED] as any).name,
                        value: String(STATUSES.PUBLISHED),
                      },
                      {
                        label: (ITEM_STATUSES_DICT[STATUSES.UNLISTED] as any).name,
                        value: String(STATUSES.UNLISTED),
                      },
                      {
                        label: (ITEM_STATUSES_DICT[STATUSES.UNPUBLISHED] as any).name,
                        value: String(STATUSES.UNPUBLISHED),
                      }]}
                    onValueChange={(value) =>
                      this.onUpdateItemStatus(parseInt(value, 10))}
                  />
                  <div className="text-muted-color text-xs" dangerouslySetInnerHTML={{__html: (ITEM_STATUSES_DICT[status] as any).description}} />
                </div>
              </div>
            </div>
            <div className="mt-4">
              <ImageDescriptionEditor
                availability={this.props.altTextAvailability}
                language={String(item.language || feed.channel?.language || "")}
                mediaUrl={typeof item.image === "string" ? item.image : undefined}
                itemId={itemId}
                scope="item"
              />
            </div>
            <div className="mt-8 pt-8 border-t">
              <div data-checklist-field="description">
                <AdminRichEditor
                  labelComponent={<AdminHelpLabel help={CONTROLS_TEXTS_DICT[ITEM_CONTROLS.DESCRIPTION]}/>}
                  value={item.description}
                  onChange={(value: any) => this.onUpdateItemMeta({'description': value})}
                  spellingWords={this.proofreadingUnderlinedWords()}
                  extra={{
                    publicBucketUrl,
                    folderName: `items/${itemId}`,
                    mediaStorageReady,
                  }}
                />
              </div>
            </div>
          </div>
          <div
            className="rounded-[14px] border bg-card p-5 text-card-foreground shadow-xs"
            data-checklist-field="categories"
          >
            <div className="mb-2 text-sm font-semibold text-foreground">Categories</div>
            <p className="mb-4 text-xs text-muted-foreground">
              Assign up to {MAX_CATEGORIES_PER_ITEM} categories to this post.
            </p>
            {this.props.categories?.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                No categories yet. Add categories in the Categories page first.
              </p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {(this.props.categories ?? []).map((category) => {
                  const selected = itemCategoryIds(item).includes(category.id);
                  const atLimit = itemCategoryIds(item).length >= MAX_CATEGORIES_PER_ITEM;
                  const disabled = !selected && atLimit;
                  return (
                    <button
                      aria-pressed={selected}
                      className={cn(
                        "rounded-full border px-3 py-1.5 text-sm font-medium transition",
                        selected
                          ? "border-primary bg-primary/10 text-primary"
                          : "border-border bg-card text-foreground hover:border-primary/40 hover:bg-accent/30",
                        disabled && "cursor-not-allowed opacity-45",
                      )}
                      disabled={disabled}
                      key={category.id}
                      onClick={() => {
                        const current = itemCategoryIds(item);
                        const next = selected
                          ? current.filter((id) => id !== category.id)
                          : [...current, category.id];
                        this.onUpdateItemMeta({categories: next});
                      }}
                      type="button"
                    >
                      {category.name}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
          <div className="rounded-[14px] border bg-card p-5 text-card-foreground shadow-xs">
            <div className="mb-2 text-sm font-semibold text-foreground">Series</div>
            <p className="mb-4 text-xs text-muted-foreground">
              Group this {itemKind(item)} into a series. Posts and podcasts
              keep separate series.
            </p>
            {(() => {
              const kind = itemKind(item);
              const kindSeries = (this.props.series ?? []).filter(
                (entry) => entry.kind === kind,
              );
              const selectedId = itemSeriesId(item);
              return (
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  <div className="grid gap-2">
                    <label className="text-sm font-medium" htmlFor="item-series">
                      Series
                    </label>
                    <select
                      className="rounded-[10px] border bg-card px-3 py-2 text-sm"
                      id="item-series"
                      onChange={(event) => {
                        const value = event.target.value;
                        const current = item.series as Record<string, unknown> | null;
                        this.onUpdateItemMeta({
                          series: value
                            ? {
                                ...(current && typeof current === "object"
                                  ? current
                                  : {}),
                                id: value,
                              }
                            : null,
                        });
                      }}
                      value={selectedId ?? ""}
                    >
                      <option value="">No series</option>
                      {kindSeries.map((entry) => (
                        <option key={entry.id} value={entry.id}>
                          {entry.name}
                        </option>
                      ))}
                    </select>
                    {kindSeries.length === 0 && (
                      <p className="text-xs text-muted-foreground">
                        No {kind} series yet. Add one in the Series page first.
                      </p>
                    )}
                  </div>
                  <div className="grid gap-2">
                    <label className="text-sm font-medium" htmlFor="item-series-number">
                      Series number
                    </label>
                    <input
                      className="rounded-[10px] border bg-card px-3 py-2 text-sm"
                      data-checklist-field="series.series_number"
                      id="item-series-number"
                      min="1"
                      onChange={(event) => {
                        const value = event.target.value;
                        const current = item.series as Record<string, unknown> | null;
                        this.onUpdateItemMeta({
                          series: {
                            ...(current && typeof current === "object"
                              ? current
                              : {}),
                            series_number: value === "" ? null : Number(value),
                          },
                        });
                      }}
                      placeholder="Optional"
                      type="number"
                      value={itemSeriesNumber(item)}
                    />
                  </div>
                </div>
              );
            })()}
          </div>
          <div className="rounded-[14px] border bg-card p-5 text-card-foreground shadow-xs">
            <details onToggle={scrollExpandedAdminSectionIntoView}>
              <summary className="m-page-summary">Podcast-specific fields</summary>
              <div className="grid grid-cols-1 gap-8">
                <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-3">
                  <AdminRadioGroup
                    labelComponent={<AdminHelpLabel help={CONTROLS_TEXTS_DICT[ITEM_CONTROLS.ITUNES_EXPLICIT]}/>}
                    name="lh-explicit"
                    value={item['itunes:explicit'] ? 'yes' : 'no'}
                    options={[{
                      label: 'yes',
                      value: 'yes',
                    }, {
                      label: 'no',
                      value: 'no',
                    }]}
                    onValueChange={(value) => this.onUpdateItemMeta({'itunes:explicit': value === 'yes'})}
                  />
                  <AdminInput
                    labelComponent={<AdminHelpLabel help={CONTROLS_TEXTS_DICT[ITEM_CONTROLS.GUID]}/>}
                    value={item.guid || itemId}
                    onChange={(e: any) => this.onUpdateItemMeta({'guid': e.target.value})}
                  />
                  <AdminInput
                    labelComponent={<AdminHelpLabel help={CONTROLS_TEXTS_DICT[ITEM_CONTROLS.ITUNES_TITLE]}/>}
                    value={item['itunes:title']}
                    onChange={(e: any) => this.onUpdateItemMeta({'itunes:title': e.target.value})}
                  />
                </div>
                <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
                  <AdminRadioGroup
                    labelComponent={<AdminHelpLabel help={CONTROLS_TEXTS_DICT[ITEM_CONTROLS.ITUNES_EPISODE_TYPE]}/>}
                    name="feed-itunes-episodetype"
                    value={item['itunes:episodeType']}
                    options={[{
                      label: 'full',
                      value: 'full',
                    }, {
                      label: 'trailer',
                      value: 'trailer',
                    }, {
                      label: 'bonus',
                      value: 'bonus',
                    },
                    ]}
                    onValueChange={(value) => this.onUpdateItemMeta({'itunes:episodeType': value})}
                  />
                  <AdminInput
                    type="number"
                    labelComponent={<AdminHelpLabel help={CONTROLS_TEXTS_DICT[ITEM_CONTROLS.ITUNES_SEASON]}/>}
                    value={item['itunes:season']}
                    extraParams={{min: "1"}}
                    onChange={(e: any) => this.onUpdateItemMeta({'itunes:season': e.target.value})}
                  />
                  <AdminInput
                    type="number"
                    labelComponent={<AdminHelpLabel help={CONTROLS_TEXTS_DICT[ITEM_CONTROLS.ITUNES_EPISODE]}/>}
                    value={item['itunes:episode']}
                    extraParams={{min: "1"}}
                    onChange={(e: any) => this.onUpdateItemMeta({'itunes:episode': e.target.value})}
                  />
                </div>
                <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
                  <AdminRadioGroup
                    labelComponent={<AdminHelpLabel help={CONTROLS_TEXTS_DICT[ITEM_CONTROLS.ITUNES_BLOCK]}/>}
                    name="feed-itunes-block"
                    value={item['itunes:block'] ? 'yes' : 'no'}
                    options={[{
                      label: 'Yes',
                      value: 'yes',
                    }, {
                      label: 'No',
                      value: 'no',
                    }]}
                    onValueChange={(value) => this.onUpdateItemMeta({'itunes:block': value === 'yes'})}
                  />
                </div>
              </div>
              <PodcastEditor value={item.podcast} channel={feed.channel?.podcast} itemId={itemId}
                language={feed.channel?.language} publicBucketUrl={publicBucketUrl}
                mediaStorageReady={mediaStorageReady} error={this.state.podcastError}
                onChange={(podcast) => this.onUpdateItemMeta({podcast})} />
            </details>
          </div>
          <SeoEditor value={item} channel={feed.channel} itemId={itemId} feed={feed}
            publicBucketUrl={publicBucketUrl} mediaStorage={mediaStorage} error={this.state.seoError}
            onChange={(patch, previousImage) => this.onUpdateItemMeta(patch, {
              replacedImageUrls: queueReplacedImageUrl(this.state.replacedImageUrls, previousImage),
            })}
            onApplySlug={async (slug) => {
              if (!await this.autosave.flush()) return false;
              await new Promise<void>((resolve) => this.setState((previous: any) => ({
                item: {...previous.item, applySlug: slug},
              }), () => { this.autosave.markChanged({immediate: true}); resolve(); }));
              return this.autosave.flush();
            }} />
        </div>
        <div className="xl:col-span-3">
          <div className="grid gap-4 xl:sticky xl:top-4">
            <ChecklistPanel
              findings={checklist}
              onAllowException={this.allowStyleException}
              onFixStyle={this.fixStyleFindings}
              overrides={this.state.publishOverrides}
            />
            <ProofreadingPanel
              checking={this.state.proofreadingChecking}
              error={this.state.proofreadingError ??
                this.state.spellcheck.error}
              note={this.state.proofreadingNote}
              onAccept={this.acceptProofreading}
              onAddWord={(word) => void this.addPersonalWord(word)}
              onCheck={(scope) => void this.checkProofreading(scope)}
              onReject={this.rejectProofreading}
              proposals={this.proofreadingSuggestions()}
              spellingReady={this.state.spellingReady}
              unresolvedWords={this.proofreadingUnresolvedWords()}
              variant={this.props.proofreadingSettings?.spellingVariant ?? "us"}
            />
            <SecondReaderPanel
              asked={this.state.secondReader.asked}
              asking={this.state.secondReader.asking}
              error={this.state.secondReader.error}
              note={this.state.secondReader.note}
              onAsk={() => void this.secondReader.ask(
                String(item.description ?? ""),
              )}
              onDismiss={(question) => this.secondReader.dismiss(question)}
              onSelect={(question) => this.secondReader.select(question)}
              questions={this.state.secondReader.questions}
              stale={this.state.secondReader.html !== undefined &&
                this.state.secondReader.html !==
                  String(item.description ?? "")}
              suppressed={this.state.secondReader.suppressed}
            />
            <AdminSaveAction
              {...autosaveState}
              idleMessage={action === 'create'
                ? 'Start editing to create an unpublished draft.'
                : undefined}
            >
              {status !== STATUSES.PUBLISHED && (
                <>
                  <Button
                    aria-describedby="publish-item-description"
                    className="w-full"
                    disabled={autosaveState.phase === "saving"}
                    onClick={this.publish}
                    type="button"
                    variant="outline"
                  >
                    Publish
                  </Button>
                  <p
                    className="mt-2 text-xs text-muted-foreground"
                    id="publish-item-description"
                  >
                    Save and change status to published
                  </p>
                  {blockingChecklistCount > 0 && (
                    <p className="mt-2 text-xs text-destructive">
                      {blockingChecklistCount} blocking{" "}
                      {blockingChecklistCount === 1 ? "finding" : "findings"}{" "}
                      must be overridden before publishing.
                    </p>
                  )}
                </>
              )}
            </AdminSaveAction>
            {action === 'edit' && <div>
              <AdminSideQuickLinks
                AdditionalLinksDiv={<div className="flex flex-wrap">
                  <SideQuickLink url={itemUrl({...item, id: itemId})} text="web item"/>
                  <SideQuickLink url={PUBLIC_URLS.jsonItem(itemId)} text="json item"/>
                </div>}
              />
              <div className="mt-4 flex justify-center rounded-[14px] border bg-card p-5 text-card-foreground shadow-xs">
                <AlertDialog>
                  <AlertDialogTrigger render={<Button disabled={deleting} type="button" variant="ghost" className="text-destructive hover:bg-destructive/10 hover:text-destructive" />}>
                    <Trash2Icon aria-hidden="true" className="size-4" />
                    Delete this item
                  </AlertDialogTrigger>
                  <AlertDialogContent>
                    <AlertDialogHeader>
                      <AlertDialogTitle>Delete this item?</AlertDialogTitle>
                      <AlertDialogDescription>
                        This permanently removes the item from your dashboard and public feeds. This action cannot be undone.
                      </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                      <AlertDialogCancel disabled={deleting}>Cancel</AlertDialogCancel>
                      <AlertDialogAction disabled={deleting} type="button" variant="destructive" onClick={this.onDelete}>
                        {deleting ? 'Deleting...' : 'Delete item'}
                      </AlertDialogAction>
                    </AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>
              </div>
            </div>}
          </div>
        </div>
      </form>
      <PublishOverrideDialog
        error={this.state.overrideError}
        findings={this.state.overrideFindings}
        onCancel={() => this.setState({overrideOpen: false})}
        onConfirm={() => void this.confirmOverride()}
        onOpenChange={(open: boolean) => this.setState({overrideOpen: open})}
        open={this.state.overrideOpen}
        recording={this.state.recordingOverride}
      />
    </AdminPageApp>);
  }
}
