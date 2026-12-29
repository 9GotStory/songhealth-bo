import type { Change } from '@shared/schemas/audit';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { useEffect, useEffectEvent } from 'react';
import { categoriesQueryOptions, staffNamesQueryOptions } from '../staff';
import { lacksName, type Names } from './describe-change';
import { changesQueryOptions, type HistoryScope } from './queries';

/** The part of a history that has loaded, and how to go on from there. */
export interface LoadedHistory {
  changes: Change[];
  names: Names;
  /** The id that the next page starts below. `null` when everything is here. */
  nextBefore: number | null;
  loadMore: () => void;
  isLoadingMore: boolean;
  /** Why the next page did not load. */
  moreError: Error | null;
}

/**
 * Loads a history together with the names of today for the ids in it. `namesCategories` is for whoever
 * reads about more than Tasks: only an admin can load the names of departments and employment types.
 */
export function useHistory(scope: HistoryScope, { namesCategories }: { namesCategories: boolean }) {
  const history = useInfiniteQuery(changesQueryOptions(scope));
  const staff = useQuery(staffNamesQueryOptions);
  const departments = useQuery({
    ...categoriesQueryOptions('departments'),
    enabled: namesCategories,
  });
  const employmentTypes = useQuery({
    ...categoriesQueryOptions('employment-types'),
    enabled: namesCategories,
  });
  const nameLists = namesCategories ? [staff, departments, employmentTypes] : [staff];

  const names: Names | undefined = nameLists.every(({ data }) => data)
    ? {
        staff: byId(staff.data),
        departments: byId(departments.data),
        employmentTypes: byId(employmentTypes.data),
      }
    : undefined;
  const changes = history.data?.pages.flatMap((page) => page.changes);

  // Someone else may have added what a change tells of after the names were loaded.
  const isNameMissing = names !== undefined && changes?.some((change) => lacksName(change, names));
  const refreshNames = useEffectEvent(() => {
    for (const list of nameLists) {
      void list.refetch();
    }
  });
  useEffect(() => {
    if (isNameMissing) {
      refreshNames();
    }
  }, [isNameMissing, history.dataUpdatedAt]);

  const failed = [history, ...nameLists].filter((query) => query.isError && !query.data);
  const loaded: LoadedHistory | undefined =
    names && changes
      ? {
          changes,
          names,
          nextBefore: history.data?.pages.at(-1)?.nextBefore ?? null,
          loadMore: () => void history.fetchNextPage(),
          isLoadingMore: history.isFetchingNextPage,
          moreError: history.isFetchNextPageError ? history.error : null,
        }
      : undefined;

  return {
    loaded,
    names,
    /** Why there is nothing to show, once it is known. */
    error: failed[0]?.error ?? null,
    retry: () => failed.forEach((query) => void query.refetch()),
  };
}

const byId = (entries: { id: number; name: string }[] = []) =>
  new Map(entries.map(({ id, name }) => [id, name]));
