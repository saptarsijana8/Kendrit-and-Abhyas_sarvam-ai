-- Kendrit & Abhyas — demo seed content.
-- CLEARLY LABELLED DEMO DATA for local development and evaluation only.
-- It is not authored curriculum. Replace it with reviewed content before
-- running with real learners. Safe to re-run (fixed ids, on conflict do nothing).

insert into public.subjects (id, name, slug, description) values
  ('11111111-1111-4111-8111-111111111111', 'Mathematics', 'mathematics', 'Demo subject — school mathematics.'),
  ('22222222-2222-4222-8222-222222222222', 'Science', 'science', 'Demo subject — school science.')
on conflict (id) do nothing;

insert into public.topics (id, subject_id, name, slug, description) values
  ('11111111-1111-4111-8111-111111111112', '11111111-1111-4111-8111-111111111111', 'Linear equations', 'linear-equations', 'Solving equations of the form ax + b = c.'),
  ('11111111-1111-4111-8111-111111111113', '11111111-1111-4111-8111-111111111111', 'Fractions', 'fractions', 'Comparing, adding and simplifying fractions.'),
  ('22222222-2222-4222-8222-222222222223', '22222222-2222-4222-8222-222222222222', 'Photosynthesis', 'photosynthesis', 'How green plants make their own food.'),
  ('22222222-2222-4222-8222-222222222224', '22222222-2222-4222-8222-222222222222', 'Force and motion', 'force-and-motion', 'Newton''s three laws in everyday examples.')
on conflict (id) do nothing;

insert into public.learning_materials (id, topic_id, title, body, language, source_name, license, status, published_at) values
  ('aaaaaaaa-0000-4000-8000-000000000001', '11111111-1111-4111-8111-111111111112',
   'Solving a linear equation in one variable',
   'A linear equation in one variable can be written as ax + b = c, where a is not zero. Keep the equation balanced: whatever you do to one side, do to the other. Step 1: subtract b from both sides. Step 2: divide both sides by a. Example: 2x + 3 = 11 becomes 2x = 8, then x = 4. Always check your answer by substituting it back.',
   'en', 'Kendrit & Abhyas demo content', 'Demo — not for redistribution', 'published', now()),
  ('aaaaaaaa-0000-4000-8000-000000000002', '22222222-2222-4222-8222-222222222223',
   'What happens during photosynthesis',
   'Photosynthesis is the process by which green plants make their own food. Chlorophyll, the green pigment in chloroplasts, absorbs light energy. Using that energy, the plant combines carbon dioxide from the air with water from the soil to make glucose, and releases oxygen. The overall word equation is: carbon dioxide + water → glucose + oxygen (in the presence of light and chlorophyll).',
   'en', 'Kendrit & Abhyas demo content', 'Demo — not for redistribution', 'published', now())
on conflict (id) do nothing;

-- Questions (learner-safe columns only — explanation lives in the answer key).
insert into public.questions (id, topic_id, prompt, options, language, difficulty, source_name, license, status) values
  ('bbbbbbbb-0000-4000-8000-000000000001', '11111111-1111-4111-8111-111111111112', 'Solve for x: 2x + 3 = 11', '["3","4","5","7"]'::jsonb, 'en', 1, 'Kendrit & Abhyas demo content', 'Demo — not for redistribution', 'published'),
  ('bbbbbbbb-0000-4000-8000-000000000002', '11111111-1111-4111-8111-111111111112', 'If 5x − 2 = 3x + 8, what is x?', '["3","4","5","6"]'::jsonb, 'en', 2, 'Kendrit & Abhyas demo content', 'Demo — not for redistribution', 'published'),
  ('bbbbbbbb-0000-4000-8000-000000000003', '11111111-1111-4111-8111-111111111112', 'A number is tripled and then 4 is added, giving 19. What is the number?', '["3","5","7","15"]'::jsonb, 'en', 2, 'Kendrit & Abhyas demo content', 'Demo — not for redistribution', 'published'),
  ('bbbbbbbb-0000-4000-8000-000000000004', '11111111-1111-4111-8111-111111111112', 'Which value of x satisfies x/2 + 1 = 4?', '["4","5","6","8"]'::jsonb, 'en', 1, 'Kendrit & Abhyas demo content', 'Demo — not for redistribution', 'published'),
  ('bbbbbbbb-0000-4000-8000-000000000005', '22222222-2222-4222-8222-222222222223', 'Which gas do green plants take in during photosynthesis?', '["Oxygen","Carbon dioxide","Nitrogen","Hydrogen"]'::jsonb, 'en', 1, 'Kendrit & Abhyas demo content', 'Demo — not for redistribution', 'published'),
  ('bbbbbbbb-0000-4000-8000-000000000006', '22222222-2222-4222-8222-222222222223', 'Where does photosynthesis mainly take place in a plant cell?', '["Mitochondria","Nucleus","Chloroplast","Ribosome"]'::jsonb, 'en', 2, 'Kendrit & Abhyas demo content', 'Demo — not for redistribution', 'published'),
  ('bbbbbbbb-0000-4000-8000-000000000007', '22222222-2222-4222-8222-222222222223', 'Which gas is released as a by-product of photosynthesis?', '["Carbon dioxide","Oxygen","Nitrogen","Water vapour"]'::jsonb, 'en', 1, 'Kendrit & Abhyas demo content', 'Demo — not for redistribution', 'published'),
  ('bbbbbbbb-0000-4000-8000-000000000008', '22222222-2222-4222-8222-222222222223', 'Which pigment absorbs light energy during photosynthesis?', '["Haemoglobin","Melanin","Chlorophyll","Keratin"]'::jsonb, 'en', 1, 'Kendrit & Abhyas demo content', 'Demo — not for redistribution', 'published')
on conflict (id) do nothing;

-- Answer keys: correct option index + explanation (protected from learners).
insert into public.question_answer_keys (question_id, answer_key, explanation) values
  ('bbbbbbbb-0000-4000-8000-000000000001', '{"correct_index":1}'::jsonb, 'Subtract 3 from both sides: 2x = 8. Divide by 2: x = 4.'),
  ('bbbbbbbb-0000-4000-8000-000000000002', '{"correct_index":2}'::jsonb, 'Subtract 3x from both sides: 2x − 2 = 8. Add 2: 2x = 10. Divide by 2: x = 5.'),
  ('bbbbbbbb-0000-4000-8000-000000000003', '{"correct_index":1}'::jsonb, 'Let the number be n. Then 3n + 4 = 19, so 3n = 15 and n = 5.'),
  ('bbbbbbbb-0000-4000-8000-000000000004', '{"correct_index":2}'::jsonb, 'Subtract 1 from both sides: x/2 = 3. Multiply by 2: x = 6.'),
  ('bbbbbbbb-0000-4000-8000-000000000005', '{"correct_index":1}'::jsonb, 'Plants take in carbon dioxide from the air through their leaves.'),
  ('bbbbbbbb-0000-4000-8000-000000000006', '{"correct_index":2}'::jsonb, 'Chloroplasts contain chlorophyll and are the main site of photosynthesis.'),
  ('bbbbbbbb-0000-4000-8000-000000000007', '{"correct_index":1}'::jsonb, 'Oxygen is released as a by-product when water is split.'),
  ('bbbbbbbb-0000-4000-8000-000000000008', '{"correct_index":2}'::jsonb, 'Chlorophyll is the green pigment that absorbs light energy.')
on conflict (question_id) do nothing;
