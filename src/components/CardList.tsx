import { Trans } from '@lingui/react/macro';
import {
  List,
  ListItem,
  ListItemButton,
  ListItemText,
  ListSubheader,
  ToggleButton,
  ToggleButtonGroup,
} from '@mui/material';
import cn from 'classnames';
import { memoize } from 'proxy-memoize';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ContentType } from 'thu-learn-lib';
import styles from '../css/list.module.css';
import { downloadAllUnreadFiles, loadMoreCard, setHomeworkFilter } from '../redux/actions';
import { useAppDispatch, useAppSelector } from '../redux/hooks';
import type { HomeworkFilter } from '../redux/reducers/ui';
import ContentCard from './ContentCard';

const selectBaseCards = memoize((state: Parameters<Parameters<typeof useAppSelector>[0]>[0]) =>
  state.helper.loggedIn
    ? state.ui.cardList
        .map(({ type, id }) => state.data[`${type}Map`][id])
        .filter(
          (c) =>
            !!c &&
            c.title.toLocaleLowerCase().includes(state.ui.titleFilter?.toLocaleLowerCase() ?? ''),
        )
    : [],
);

const CardList = () => {
  const dispatch = useAppDispatch();
  const threshold = useAppSelector((state) => state.ui.cardVisibilityThreshold);
  const originalCardList = useAppSelector((state) => state.ui.cardList);
  const cardFilterType = useAppSelector((state) => state.ui.cardFilter.type);
  const homeworkFilter = useAppSelector((state) => state.ui.homeworkFilter);
  const isHomeworkView = cardFilterType === ContentType.HOMEWORK;

  const [_onTop, setOnTop] = useState(true);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    void originalCardList;
    void homeworkFilter;
    if (scrollRef.current) {
      scrollRef.current.scrollTop = 0;
      setOnTop(true);
    }
  }, [originalCardList, homeworkFilter]);

  const baseCards = useAppSelector(selectBaseCards);

  const { totalHomeworkCount, unfinishedHomeworkCount, finishedHomeworkCount } = useMemo(() => {
    if (!isHomeworkView) {
      return { totalHomeworkCount: 0, unfinishedHomeworkCount: 0, finishedHomeworkCount: 0 };
    }
    let unfinished = 0;
    let finished = 0;
    for (const c of baseCards) {
      if (c.type === ContentType.HOMEWORK) {
        if (c.submitted) {
          finished += 1;
        } else {
          unfinished += 1;
        }
      }
    }
    return {
      totalHomeworkCount: unfinished + finished,
      unfinishedHomeworkCount: unfinished,
      finishedHomeworkCount: finished,
    };
  }, [baseCards, isHomeworkView]);

  const cards = useMemo(() => {
    if (!isHomeworkView || homeworkFilter === 'all') return baseCards;
    return baseCards.filter((c) =>
      c.type === ContentType.HOMEWORK
        ? homeworkFilter === 'finished'
          ? c.submitted
          : !c.submitted
        : true,
    );
  }, [baseCards, isHomeworkView, homeworkFilter]);

  const filtered = cards.slice(0, threshold);
  const unreadFileCount = cards.reduce((count, c) => {
    if (c.type === ContentType.FILE && !c.hasRead) return count + 1;
    return count;
  }, 0);
  const canLoadMore = threshold < cards.length;

  return (
    <div
      className={styles.card_list}
      onScroll={(ev) => {
        const self = ev.target as HTMLDivElement;
        setOnTop(self.scrollTop === 0);

        if (!canLoadMore) return;
        const bottomLine = self.scrollTop + self.clientHeight;
        if (bottomLine + 180 > self.scrollHeight) {
          // 80 px on load more hint
          dispatch(loadMoreCard());
        }
      }}
      ref={scrollRef}
    >
      <List className={styles.card_list_inner} component="nav" subheader={<div />}>
        {isHomeworkView && (
          <ListSubheader
            component="div"
            className={styles.card_list_header_floating}
            sx={{ px: 1, py: 0.75, lineHeight: 'normal' }}
          >
            <ToggleButtonGroup
              color="primary"
              size="small"
              exclusive
              fullWidth
              value={homeworkFilter}
              onChange={(_ev, val: HomeworkFilter | null) => {
                if (val !== null) {
                  dispatch(setHomeworkFilter(val));
                }
              }}
            >
              <ToggleButton value="all" sx={{ py: 0.5 }}>
                <Trans>全部</Trans> ({totalHomeworkCount})
              </ToggleButton>
              <ToggleButton value="unfinished" sx={{ py: 0.5 }}>
                <Trans>未完成</Trans> ({unfinishedHomeworkCount})
              </ToggleButton>
              <ToggleButton value="finished" sx={{ py: 0.5 }}>
                <Trans>已完成</Trans> ({finishedHomeworkCount})
              </ToggleButton>
            </ToggleButtonGroup>
          </ListSubheader>
        )}

        {unreadFileCount !== 0 && (
          <ListSubheader
            component="div"
            className={cn(styles.card_list_header, styles.card_list_header_floating)}
          >
            <ListItemButton
              onClick={() => {
                dispatch(downloadAllUnreadFiles(cards));
              }}
            >
              <ListItemText sx={{ textAlign: 'center' }}>
                <Trans>下载所有未读文件（共 {unreadFileCount?.toString()} 个）</Trans>
              </ListItemText>
            </ListItemButton>
          </ListSubheader>
        )}

        {filtered.map((c) => (
          <ContentCard key={`${c.type}-${c.id}`} type={c.type} id={c.id} />
        ))}

        {filtered.length === 0 && (
          <ListItem disablePadding>
            <ListItemText sx={{ textAlign: 'center', opacity: 0.6 }}>
              <Trans>这里什么也没有</Trans>
            </ListItemText>
          </ListItem>
        )}

        {canLoadMore && (
          <ListItem disablePadding>
            <ListItemButton onClick={() => dispatch(loadMoreCard())}>
              <ListItemText sx={{ textAlign: 'center' }}>
                <Trans>加载更多</Trans>
              </ListItemText>
            </ListItemButton>
          </ListItem>
        )}
      </List>
    </div>
  );
};

export default CardList;
