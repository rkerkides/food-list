"use client";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { FormError } from "@/components/ui/form-error";
import { Field, Input, Select, Textarea } from "@/components/ui/input";
import {
  FOOD_ITEM_CATEGORIES,
  FOOD_ITEM_CATEGORY_LABELS,
  OCCASION_LABELS,
  VISIT_OCCASIONS,
  type FoodItemCategory,
  type VisitOccasion,
  type VisitWithItems,
} from "@/lib/domain/types";
import { cn } from "@/lib/utils/cn";
import { parseAmount } from "@/lib/utils/amount";
import { formatEur, todayIsoDate } from "@/lib/utils/format";
import { runAction } from "@/lib/utils/run-action";
import { Loader2, Plus, Star, Trash2, X } from "lucide-react";
import { useRouter } from "next/navigation";
import * as React from "react";
import { deleteVisitAction, logVisitAction, updateVisitAction } from "@/app/actions/visits";

interface DraftItem {
  key: string;
  name: string;
  category: FoodItemCategory | "";
  rating: number | null;
  price: string;
  comment: string;
  isHighlight: boolean;
}

function emptyItem(): DraftItem {
  return {
    key: Math.random().toString(36).slice(2),
    name: "",
    category: "",
    rating: null,
    price: "",
    comment: "",
    isHighlight: false,
  };
}

interface VisitDialogProps {
  placeId: string;
  placeName: string;
  visit?: VisitWithItems;
  lastSpend?: number | null;
}

export function LogVisitDialog({ trigger, ...form }: VisitDialogProps & { trigger?: React.ReactNode }) {
  const [open, setOpen] = React.useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{trigger ?? <Button size="sm">Log visit</Button>}</DialogTrigger>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="text-xl">{form.visit ? "Edit visit" : "Log a visit"}</DialogTitle>
          <p className="text-sm text-ink-muted">{form.placeName}</p>
        </DialogHeader>
        {/* Mounted per opening, so the form always starts from what is saved. */}
        <VisitForm {...form} onClose={() => setOpen(false)} />
      </DialogContent>
    </Dialog>
  );
}

function VisitForm({ placeId, visit, lastSpend, onClose }: Omit<VisitDialogProps, "placeName"> & { onClose: () => void }) {
  const router = useRouter();
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [visitedAt, setVisitedAt] = React.useState(
    visit ? visit.visitedAt.slice(0, 10) : todayIsoDate(),
  );
  const [occasion, setOccasion] = React.useState<VisitOccasion | "">(visit?.occasion ?? "");
  const [rating, setRating] = React.useState<number | null>(visit?.rating ?? null);
  const [spend, setSpend] = React.useState(
    visit?.spendPerPerson != null ? String(visit.spendPerPerson) : "",
  );
  const [partySize, setPartySize] = React.useState(visit?.partySize ? String(visit.partySize) : "");
  const [thoughts, setThoughts] = React.useState(visit?.thoughts ?? "");
  const [wouldReturn, setWouldReturn] = React.useState<boolean | null>(visit ? visit.wouldReturn : true);
  const [tags, setTags] = React.useState(visit?.tags.join(", ") ?? "");
  const [items, setItems] = React.useState<DraftItem[]>(
    visit && visit.items.length > 0
      ? visit.items.map((item) => ({
          key: item.id,
          name: item.name,
          category: (item.category ?? "") as FoodItemCategory | "",
          rating: item.rating,
          price: item.price != null ? String(item.price) : "",
          comment: item.comment ?? "",
          isHighlight: item.isHighlight,
        }))
      : [emptyItem()],
  );

  function updateItem(key: string, patch: Partial<DraftItem>) {
    setItems((current) =>
      current.map((item) => (item.key === key ? { ...item, ...patch } : item)),
    );
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    const unnamed = items.some(
      (item) => !item.name.trim() && (item.rating || item.price.trim() || item.comment.trim() || item.isHighlight),
    );
    if (unnamed) {
      setError("Name each dish you added details for, or remove it.");
      return;
    }
    setSaving(true);

    const payload = {
      placeId,
      visitedAt,
      occasion: occasion || null,
      partySize,
      rating,
      thoughts: thoughts.trim() || null,
      spendPerPerson: spend,
      wouldReturn,
      tags: tags
        .split(",")
        .map((tag) => tag.trim())
        .filter(Boolean),
      items: items
        .filter((item) => item.name.trim().length > 0)
        .map((item) => ({
          name: item.name.trim(),
          category: item.category || null,
          rating: item.rating,
          comment: item.comment.trim() || null,
          isHighlight: item.isHighlight,
          price: item.price,
        })),
    };

    const result = await runAction(() => (visit ? updateVisitAction(visit.id, payload) : logVisitAction(payload)));
    setSaving(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    onClose();
    router.refresh();
  }

  const dishes = items.filter((item) => item.name.trim().length > 0);
  const estimatedTotal = dishes.reduce((sum, item) => {
    const price = parseAmount(item.price);
    return sum + (price.ok ? (price.value ?? 0) : 0);
  }, 0);

  return (
        <form onSubmit={handleSubmit}>
          <DialogBody className="space-y-5">
            {error ? <FormError>{error}</FormError> : null}

            <div className="grid gap-3 sm:grid-cols-3">
              <Field label="Date">
                <Input
                  type="date"
                  value={visitedAt}
                  max={todayIsoDate()}
                  onChange={(event) => setVisitedAt(event.target.value)}
                  required
                />
              </Field>
              <Field label="Occasion">
                <Select
                  value={occasion}
                  onChange={(event) => setOccasion(event.target.value as VisitOccasion | "")}
                >
                  <option value="">Not specified</option>
                  {VISIT_OCCASIONS.map((value) => (
                    <option key={value} value={value}>
                      {OCCASION_LABELS[value]}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="People">
                <Input
                  inputMode="numeric"
                  placeholder="2"
                  value={partySize}
                  onChange={(event) => setPartySize(event.target.value)}
                />
              </Field>
            </div>

            <div className="space-y-3 rounded-2xl border border-line bg-surface p-4">
              <div className="flex items-center justify-between gap-3">
                <span className="text-xs font-semibold tracking-wide text-ink-soft uppercase">
                  Overall rating
                </span>
                <div className="flex items-center gap-1">
                  {[1, 2, 3, 4, 5].map((step) => (
                    <button
                      key={step}
                      type="button"
                      aria-label={`${step} star${step === 1 ? "" : "s"}`}
                      aria-pressed={rating === step}
                      onClick={() => setRating(rating === step ? null : step)}
                      className="rounded-full p-0.5 transition hover:scale-110"
                    >
                      <Star
                        className={cn(
                          "size-7",
                          rating !== null && step <= rating
                            ? "fill-star text-star"
                            : "text-line-strong",
                        )}
                        strokeWidth={1.5}
                      />
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Spend per person" hint="In euro. Improves your budget estimates.">
                  <Input
                    inputMode="decimal"
                    placeholder={lastSpend ? `Last time ${lastSpend}` : "e.g. 24"}
                    value={spend}
                    onChange={(event) => setSpend(event.target.value)}
                  />
                </Field>
                <Field label="Tags" hint="Comma separated">
                  <Input
                    placeholder="date night, worth the drive"
                    value={tags}
                    onChange={(event) => setTags(event.target.value)}
                  />
                </Field>
              </div>

              <div className="flex items-center justify-between gap-3 rounded-xl bg-surface-muted px-3 py-2.5">
                <div>
                  <p className="text-sm font-medium">Would I go back?</p>
                  <p className="text-xs text-ink-muted">{wouldReturn === null ? "Not answered yet" : "Helps Decide tell favourites from one-offs"}</p>
                </div>
                <div className="flex shrink-0 gap-1.5" role="group" aria-label="Would I go back?">
                  {[true, false].map((answer) => (
                    <Button
                      key={String(answer)}
                      type="button"
                      size="sm"
                      variant={wouldReturn === answer ? "olive" : "outline"}
                      aria-pressed={wouldReturn === answer}
                      onClick={() => setWouldReturn(answer)}
                    >
                      {answer ? "Yes" : "No"}
                    </Button>
                  ))}
                </div>
              </div>
            </div>

            <Field label="Thoughts">
              <Textarea
                rows={3}
                placeholder="What was good, what would you change, would you order the same again?"
                value={thoughts}
                onChange={(event) => setThoughts(event.target.value)}
              />
            </Field>

            <div className="space-y-3">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-semibold">What did you eat?</h3>
                  <p className="text-xs text-ink-muted">
                    Rating individual dishes is what makes recommendations personal.
                  </p>
                </div>
                {estimatedTotal > 0 ? (
                  <Badge variant="default" size="sm">
                    Dishes {formatEur(estimatedTotal)}
                  </Badge>
                ) : null}
              </div>

              <div className="space-y-3">
                {items.map((item, index) => (
                  <div
                    key={item.key}
                    className="space-y-3 rounded-2xl border border-line bg-surface p-3"
                  >
                    <div className="flex items-center gap-2">
                      <Input
                        aria-label="Dish name"
                        placeholder={index === 0 ? "e.g. Ribeye steak" : "Another dish"}
                        value={item.name}
                        onChange={(event) => updateItem(item.key, { name: event.target.value })}
                        className="flex-1"
                      />
                      {items.length > 1 ? (
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          aria-label="Remove dish"
                          onClick={() =>
                            setItems((current) => current.filter((entry) => entry.key !== item.key))
                          }
                        >
                          <X className="size-4" />
                        </Button>
                      ) : null}
                    </div>

                    <div className="grid gap-3 sm:grid-cols-3">
                      <Field label="Type">
                        <Select
                          value={item.category}
                          onChange={(event) =>
                            updateItem(item.key, {
                              category: event.target.value as FoodItemCategory | "",
                            })
                          }
                        >
                          <option value="">Not specified</option>
                          {FOOD_ITEM_CATEGORIES.map((category) => (
                            <option key={category} value={category}>
                              {FOOD_ITEM_CATEGORY_LABELS[category]}
                            </option>
                          ))}
                        </Select>
                      </Field>
                      <Field label="Price">
                        <Input
                          inputMode="decimal"
                          placeholder="12"
                          value={item.price}
                          onChange={(event) => updateItem(item.key, { price: event.target.value })}
                        />
                      </Field>
                      <div className="flex flex-col gap-1.5">
                        <span className="text-xs font-semibold tracking-wide text-ink-soft uppercase">
                          Rating
                        </span>
                        <div className="-ml-1 flex items-center">
                          {[1, 2, 3, 4, 5].map((step) => (
                            <button
                              key={step}
                              type="button"
                              aria-label={`${step} star${step === 1 ? "" : "s"}`}
                              aria-pressed={item.rating === step}
                              className="p-1 transition hover:scale-110 sm:p-0.5"
                              onClick={() =>
                                updateItem(item.key, { rating: item.rating === step ? null : step })
                              }
                            >
                              <Star
                                className={cn(
                                  "size-6",
                                  item.rating !== null && step <= item.rating
                                    ? "fill-star text-star"
                                    : "text-line-strong",
                                )}
                                strokeWidth={1.5}
                              />
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>

                    <Input
                      aria-label="Comment on this dish"
                      placeholder="Short comment (optional)"
                      value={item.comment}
                      onChange={(event) => updateItem(item.key, { comment: event.target.value })}
                    />

                    <label className="flex items-center gap-2 text-sm text-ink-soft">
                      <input
                        type="checkbox"
                        checked={item.isHighlight}
                        onChange={(event) =>
                          updateItem(item.key, { isHighlight: event.target.checked })
                        }
                        className="size-4 rounded border-line-strong accent-[var(--color-clay-600)]"
                      />
                      Standout highlight
                    </label>
                  </div>
                ))}
              </div>

              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setItems((current) => [...current, emptyItem()])}
                className="w-full"
              >
                <Plus className="size-4" />
                Add another dish
              </Button>
            </div>
          </DialogBody>

          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving} size="lg" className="sm:min-w-40">
              {saving ? <Loader2 className="size-4 animate-spin" /> : null}
              {visit ? "Save changes" : "Save visit"}
            </Button>
          </DialogFooter>
        </form>
  );
}

export function DeleteVisitButton({ visitId, placeId }: { visitId: string; placeId: string }) {
  const router = useRouter();
  const [pending, setPending] = React.useState(false);
  const [confirming, setConfirming] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  if (!confirming) {
    return (
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        aria-label="Delete visit"
        onClick={() => setConfirming(true)}
      >
        <Trash2 className="size-3.5" />
      </Button>
    );
  }

  return (
    <span className="inline-flex flex-wrap items-center justify-end gap-1">
      {error ? (
        <span role="alert" className="text-xs text-red-700">
          {error}
        </span>
      ) : null}
      <Button
        type="button"
        variant="danger"
        size="sm"
        disabled={pending}
        onClick={async () => {
          setPending(true);
          setError(null);
          const result = await runAction(() => deleteVisitAction(visitId, placeId));
          setPending(false);
          if (!result.ok) {
            setError(result.error ?? "That visit could not be deleted.");
            return;
          }
          setConfirming(false);
          router.refresh();
        }}
      >
        {pending ? <Loader2 className="size-3.5 animate-spin" /> : "Delete"}
      </Button>
      <Button type="button" variant="ghost" size="sm" onClick={() => setConfirming(false)}>
        Keep
      </Button>
    </span>
  );
}
