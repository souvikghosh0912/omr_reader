import React, { useCallback, useMemo, useState } from 'react';
import { Alert, FlatList, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { AppHeader, Screen } from '@/components/Screen';
import { Button, Badge } from '@/components/Button';
import { Card, CardHeader } from '@/components/Card';
import { NumberField, TextField } from '@/components/Input';
import { Banner } from '@/components/Feedback';
import { ProgressBar } from '@/components/ProgressRing';
import { SectionHeader } from '@/components/Gradient';
import { apiPost, ApiError } from '@/lib/api';
import { showErrorAlert } from '@/lib/errors';
import { useTheme } from '@/theme/ThemeProvider';
import {
  DEFAULT_ANSWER_OPTIONS,
  OptionPicker,
  QuestionAnswerRow,
  SELECTABLE_ANSWER_OPTIONS,
} from '@/features/answerSheets/OptionPicker';
import type { AnswerSheet } from '@/types/api';

interface ValidationIssue {
  code: string;
  message: string;
  entryIndex?: number;
  questionNumber?: number;
}

interface ValidationResponse {
  valid: boolean;
  errors: ValidationIssue[];
  warnings: ValidationIssue[];
}

interface CreateResponse {
  answerSheet: AnswerSheet;
  warnings: ValidationIssue[];
}

/**
 * Creates an answer sheet by hand.
 *
 * The user describes the sheet, the app generates one row per question, and
 * the correct answer for each question is chosen from the option letters.
 * A partly filled sheet can be saved as a draft.
 */
export default function CreateAnswerSheetScreen(): React.JSX.Element {
  const { colors, spacing, typography } = useTheme();
  const router = useRouter();
  const queryClient = useQueryClient();

  const [title, setTitle] = useState('');
  const [examinationName, setExaminationName] = useState('');
  const [subject, setSubject] = useState('');
  const [description, setDescription] = useState('');
  const [totalQuestions, setTotalQuestions] = useState('20');
  const [options, setOptions] = useState<string[]>(DEFAULT_ANSWER_OPTIONS);
  const [answers, setAnswers] = useState<Record<number, string>>({});
  const [generated, setGenerated] = useState(false);
  const [issues, setIssues] = useState<ValidationIssue[]>([]);
  const [intent, setIntent] = useState<'save' | 'draft'>('save');

  const questionCount = Number.parseInt(totalQuestions, 10);
  const validQuestionCount =
    Number.isFinite(questionCount) && questionCount >= 1 && questionCount <= 1000
      ? questionCount
      : 0;

  const answeredCount = Object.keys(answers).length;
  const missingCount = validQuestionCount > 0 ? validQuestionCount - answeredCount : 0;

  const questions = useMemo(
    () => Array.from({ length: validQuestionCount }, (_, index) => index + 1),
    [validQuestionCount],
  );

  const setAnswer = useCallback(
    (questionNumber: number, option: string) => {
      setAnswers((current) => ({ ...current, [questionNumber]: option }));
      setIssues([]);
    },
    [],
  );

  const toggleOption = useCallback((option: string) => {
    setOptions((current) => {
      if (current.includes(option)) {
        // At least two options are always required.
        if (current.length <= 2) return current;
        const next = current.filter((entry) => entry !== option);

        // Drop any answers that used the removed option.
        setAnswers((answersState) => {
          const updated: Record<number, string> = {};
          for (const [question, value] of Object.entries(answersState)) {
            if (value !== option) updated[Number(question)] = value;
          }
          return updated;
        });

        return next;
      }

      return [...current, option].sort();
    });
  }, []);

  const validation = useMutation({
    mutationFn: async (draft: boolean) => {
      const entries = Object.entries(answers)
        .map(([questionNumber, correctAnswer]) => ({
          questionNumber: Number(questionNumber),
          correctAnswer,
        }))
        .sort((a, b) => a.questionNumber - b.questionNumber);

      const body = {
        title: title.trim(),
        examinationName: examinationName.trim() || null,
        subject: subject.trim() || null,
        description: description.trim() || null,
        totalQuestions: validQuestionCount,
        answerOptions: options,
        entries,
        sourceType: 'manual' as const,
      };

      const check = await apiPost<ValidationResponse>('/answer-sheets/validate', body);

      if (!check.valid) {
        setIssues(check.errors);
        throw new ApiError(
          check.errors[0]?.message ?? 'The answer sheet is not valid yet.',
          400,
          'validation_error',
          check.errors,
        );
      }

      const created = await apiPost<CreateResponse>('/answer-sheets', body);
      return { created, check, draft };
    },
    onSuccess: async ({ created, check, draft }) => {
      await queryClient.invalidateQueries({ queryKey: ['answer-sheets'] });
      await queryClient.invalidateQueries({ queryKey: ['history'] });

      const warnings = check.warnings.filter(
        (warning) => warning.code !== 'question_count_mismatch',
      );

      Alert.alert(
        draft ? 'Draft saved' : 'Answer sheet saved',
        warnings.length > 0
          ? `${warnings[0]?.message ?? ''}`
          : draft
            ? 'You can finish the remaining answers at any time.'
            : 'Your answer sheet is now in the library.',
        [
          {
            text: 'View',
            onPress: () =>
              router.replace(`/sheets/${created.answerSheet.id}`),
          },
          { text: 'Done', onPress: () => router.back() },
        ],
      );
    },
    onError: (error) => {
      if (error instanceof ApiError && error.code === 'validation_error') return;
      setIssues([]);
      showErrorAlert(
        'Could not save the answer sheet',
        error instanceof Error ? error.message : 'Please try again.',
        error,
        'Create Sheet',
      );
    },
  });

  const canGenerate =
    title.trim().length > 0 && validQuestionCount > 0 && options.length >= 2;

  const canSave = validQuestionCount > 0 && answeredCount === validQuestionCount;
  const canSaveDraft = answeredCount > 0;

  const renderItem = useCallback(
    ({ item }: { item: number }) => (
      <QuestionAnswerRow
        questionNumber={item}
        options={options}
        value={answers[item] ?? null}
        onChange={(option) => setAnswer(item, option)}
      />
    ),
    [answers, options, setAnswer],
  );

  return (
    <Screen scroll={false} padded={false}>
      <FlatList
        data={questions}
        keyExtractor={(item) => String(item)}
        renderItem={renderItem}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingHorizontal: spacing.xl, paddingBottom: spacing.giant }}
        ListHeaderComponent={
          <View>
            <AppHeader title="Create Answer Sheet" subtitle="Build a key by hand" />

            <View style={{ gap: spacing.lg }}>
              <Card>
                <CardHeader
                  title="Sheet details"
                  subtitle="What this key belongs to"
                />

                <View style={{ gap: spacing.lg }}>
                  <TextField
                    label="Title"
                    value={title}
                    onChangeText={(next) => {
                      setTitle(next);
                      setIssues([]);
                    }}
                    placeholder="Physics Mock Test"
                    testID="create-title"
                    hint="Shown in your library and on the results screen."
                  />

                  <TextField
                    label="Examination name (optional)"
                    value={examinationName}
                    onChangeText={setExaminationName}
                    placeholder="Unit Test 2"
                    testID="create-exam-name"
                  />

                  <TextField
                    label="Subject (optional)"
                    value={subject}
                    onChangeText={setSubject}
                    placeholder="Physics"
                    testID="create-subject"
                  />

                  <NumberField
                    label="Number of questions"
                    value={totalQuestions}
                    onChangeText={(next) => {
                      setTotalQuestions(next);
                      setIssues([]);
                    }}
                    placeholder="50"
                    testID="create-total"
                    error={
                      totalQuestions.length > 0 && validQuestionCount === 0
                        ? 'Enter a number between 1 and 1000.'
                        : null
                    }
                    hint="The sheet generates exactly this many questions."
                  />

                  <View style={{ gap: spacing.sm }}>
                    <Text style={[typography.captionStrong, { color: colors.textSecondary }]}>
                      Answer options
                    </Text>
                    <OptionPicker
                      options={SELECTABLE_ANSWER_OPTIONS}
                      value={null}
                      onChange={toggleOption}
                      testID="create-options"
                    />
                    <Text style={[typography.caption, { color: colors.textTertiary }]}>
                      Selected: {options.join(', ')}. Choose at least two.
                    </Text>
                  </View>

                  {!generated ? (
                    <Button
                      label="Generate questions"
                      onPress={() => {
                        setGenerated(true);
                        setIssues([]);
                      }}
                      disabled={!canGenerate}
                      fullWidth
                      testID="create-generate"
                    />
                  ) : (
                    <View style={{ gap: spacing.sm }}>
                      <SectionHeader
                        title={`${questions.length} questions`}
                        action={
                          <Badge
                            label={`${answeredCount}/${questions.length} answered`}
                            tone={missingCount === 0 ? 'success' : 'warning'}
                          />
                        }
                      />
                      <ProgressBar
                        percentage={
                          questions.length === 0 ? 0 : (answeredCount / questions.length) * 100
                        }
                        tone={missingCount === 0 ? colors.success : colors.primary}
                      />
                      <Button
                        label="Change number of questions"
                        variant="ghost"
                        size="sm"
                        onPress={() => setGenerated(false)}
                      />
                    </View>
                  )}
                </View>
              </Card>

              {issues.length > 0 ? (
                <Banner
                  tone="danger"
                  title="This sheet is not ready yet"
                  message={issues.map((issue) => issue.message).join('\n')}
                  error={validation.error}
                />
              ) : validation.isError ? (
                <Banner
                  tone="danger"
                  title="Could not save the answer sheet"
                  message={
                    validation.error instanceof Error
                      ? validation.error.message
                      : 'Please try again.'
                  }
                  error={validation.error}
                />
              ) : null}
            </View>
          </View>
        }
        ListFooterComponent={
          generated ? (
            <View style={{ gap: spacing.md, marginTop: spacing.xl }}>
              {missingCount > 0 ? (
                <Banner
                  tone="warning"
                  title={`${missingCount} question${missingCount === 1 ? '' : 's'} still unanswered`}
                  message={
                    canSaveDraft
                      ? 'Save it as a draft and finish it later, or fill in the remaining answers.'
                      : 'Fill in at least one answer so the sheet can be saved as a draft.'
                  }
                />
              ) : null}

              <Button
                label="Save answer sheet"
                onPress={() => {
                  setIntent('save');
                  validation.mutate(false);
                }}
                disabled={!canSave}
                loading={validation.isPending && intent === 'save'}
                fullWidth
                size="lg"
                testID="create-save"
              />

              {canSaveDraft ? (
                <Button
                  label="Save as draft"
                  variant="outline"
                  onPress={() => {
                    setIntent('draft');
                    validation.mutate(true);
                  }}
                  loading={validation.isPending && intent === 'draft'}
                  fullWidth
                  testID="create-save-draft"
                />
              ) : null}

              <Text
                style={[
                  typography.caption,
                  { color: colors.textTertiary, textAlign: 'center' },
                ]}
              >
                A draft keeps the answers you have entered so far.
              </Text>
            </View>
          ) : (
            <View />
          )
        }
      />
    </Screen>
  );
}
